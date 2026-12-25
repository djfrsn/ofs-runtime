/**
 * The changed files of a task that open in the list: their lines and numbers, a part at a time,
 * what is said where there are none, and where the focus goes. Their look: `test/browser/next/`.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { ServicesProvider } from "../../shell/services.ts";
import { Shell } from "../../shell/shell.tsx";
import { repositoryAt } from "./changes-reads.ts";
import { binaryWords, bytesText } from "./file-change.tsx";
import { useFileChange } from "./file-change-reads.ts";
import { FILE_CHANGES } from "./seed-file-changes.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** The page over the made-up server; `answer` stands in for some of its answers. */
async function open(
  state: string,
  answer: (path: string) => Response | undefined = () => undefined,
) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const asked: string[] = [];
  const ask = async (path: string) => {
    if (path.includes("/file-change?")) asked.push(path);
    return answer(path) ?? server.services.ask(path);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./task.tsx"));
  await pass();
  // The card comes closed, as every list of the page.
  fireEvent.click(screen.getByRole("button", { name: "Files changed" }));
  return asked;
}

const arrow = (path: string) =>
  screen.getByRole("button", { name: `Show the lines of ${path}` });
const row = (path: string) => {
  const item = arrow(path).closest("li");
  if (item === null) throw new Error(`no row of ${path}`);
  return item;
};
const turn = async (path: string) => {
  fireEvent.click(arrow(path));
  await pass();
};
/** What stands under the row of a file. */
const under = (path: string) =>
  row(path).querySelector(".ofs-commits-under")?.textContent;

/** The rows of a file's lines: the number before, the number after, the sign and the text. */
const linesOf = (path: string) =>
  within(screen.getByRole("table", { name: `The lines of ${path}` }))
    .getAllByRole("row")
    .map((line) =>
      within(line)
        .getAllByRole("cell", { hidden: true })
        .map((cell) => cell.textContent),
    );

const INDEX = "src/search/index.ts";
const SWAP = "src/search/swap.ts";

test("AC1: a row opens its removed and added lines with their numbers, and a second file opens beside it", async () => {
  const asked = await open("changes-files-kinds");
  expect(asked).toEqual([]);
  await turn(INDEX);
  expect(asked).toEqual([
    "/api/task/t-pull1/file-change?repository=example-org%2Fstorefront&path=src%2Fsearch%2Findex.ts",
  ]);
  expect(arrow(INDEX).getAttribute("aria-expanded")).toBe("true");
  const lines = linesOf(INDEX);
  expect(lines[0]).toEqual(["", "", "", "openIndex(name)"]);
  expect(lines[1]?.slice(0, 3)).toEqual(["38", "38", ""]);
  expect(lines[2]).toEqual([
    "39",
    "",
    "−",
    "taken away:   const at = indexes.get(name);",
  ]);
  expect(lines[3]?.slice(0, 3)).toEqual(["", "39", "+"]);
  await turn(SWAP);
  // A new file has one place with no name: no row stands over its first line.
  expect(linesOf(SWAP)[0]?.slice(0, 3)).toEqual(["", "1", "+"]);
  expect(linesOf(INDEX)).toHaveLength(7);
  await turn(INDEX);
  expect(under(INDEX)).toBeUndefined();
  expect(linesOf(SWAP)).toHaveLength(8);
});

test("AC1: the lines are there before their colours", async () => {
  await open("changes-files-kinds");
  fireEvent.click(arrow(INDEX));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(linesOf(INDEX)).toHaveLength(7);
  await act(async () => void (await import("../../kit/highlighter.ts")));
  await pass();
  await pass();
  expect(row(INDEX).querySelector('[data-token="comment"]')).not.toBeNull();
});

test("AC2: a long file shows its first part and how many are left, and more are added below", async () => {
  const asked = await open("changes-files-kinds");
  await turn(SWAP);
  expect(linesOf(SWAP)).toHaveLength(8);
  const load = () => within(row(SWAP)).getByRole("button", { name: /^Load/ });
  // The next part has no more lines than the first one had, and says how many there are in all.
  expect(load().textContent).toContain("Load 8 more");
  expect(load().textContent).toContain("45 lines left");
  const first = linesOf(SWAP);
  fireEvent.click(load());
  await pass();
  expect(asked.at(-1)).toMatch(/&from=8$/);
  expect(linesOf(SWAP)).toHaveLength(50);
  expect(linesOf(SWAP).slice(0, 8)).toEqual(first);
  expect(load().textContent).toContain("Load 3 more");
  fireEvent.click(load());
  await pass();
  expect(linesOf(SWAP)).toHaveLength(53);
  expect(linesOf(SWAP).at(-1)?.[1]).toBe("53");
  expect(within(row(SWAP)).queryByRole("button", { name: /^Load/ })).toBeNull();
});

test("AC2: a part that cannot be read leaves the lines that are there, and can be asked for again", async () => {
  let broken = true;
  await open("changes-files-kinds", (path) =>
    broken && path.endsWith("&from=8")
      ? new Response("{}", { status: 500 })
      : undefined,
  );
  await turn(SWAP);
  const load = () => within(row(SWAP)).getByRole("button", { name: /^Load/ });
  fireEvent.click(load());
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(linesOf(SWAP)).toHaveLength(8);
  expect(load().textContent).toContain("could not be read");
  broken = false;
  fireEvent.click(load());
  await pass();
  expect(linesOf(SWAP)).toHaveLength(50);
});

test("AC2: when the server compares another commit from one part to the next, all parts are read again", async () => {
  let head = "a".repeat(40);
  await open("changes-files-kinds", (path) => {
    if (!path.includes("swap.ts") || !path.includes("file-change?"))
      return undefined;
    const answer = FILE_CHANGES.get(path.split("?")[1] ?? "");
    return Response.json({ ...answer, head });
  });
  await turn(SWAP);
  head = "b".repeat(40);
  fireEvent.click(within(row(SWAP)).getByRole("button", { name: /^Load/ }));
  await pass();
  await pass();
  const numbers = linesOf(SWAP).map(([, after]) => Number(after));
  expect(numbers).toEqual(Array.from({ length: 50 }, (_, at) => at + 1));
});

test("a place that came in two parts keeps its lines when the row is drawn again, and so their colours", async () => {
  const compared = { change: "added", base: "a", head: "b", removed: 0 };
  const first = {
    state: "lines",
    ...compared,
    places: [{ lines: [{ kind: "added", after: 1, text: "x" }] }],
    rest: { lines: 1, places: 1, from: 1 },
  };
  const second = {
    state: "lines",
    ...compared,
    places: [
      { continues: true, lines: [{ kind: "added", after: 2, text: "x" }] },
    ],
  };
  const server = seededServer("task/changes-files-kinds");
  if (server === undefined) throw new Error("no such state");
  const ask = async (path: string) =>
    Response.json(path.includes("from=1") ? second : first);
  const client = new QueryClient();
  const asked = { read: "/lines", repository: "app", path: "a.ts", at: "b" };
  const { result, rerender } = renderHook(() => useFileChange(asked, true), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ServicesProvider value={{ ...server.services, ask }}>
          {children}
        </ServicesProvider>
      </QueryClientProvider>
    ),
  });
  await pass();
  act(() => result.current.rest?.load());
  await pass();
  const [place] = result.current.hunks;
  expect(place?.lines.map(({ after }) => after)).toEqual([1, 2]);
  rerender();
  expect(result.current.hunks[0]?.lines).toBe(place?.lines);
});

test("AC3: a removed file says how many lines went, and shows them when it is asked to", async () => {
  await open("changes-files-kinds");
  const path = "src/search/weekly.ts";
  await turn(path);
  expect(under(path)).toBe("File removed · 3 linesShow them");
  const show = within(row(path)).getByRole("button", { name: "Show them" });
  fireEvent.click(show);
  expect(linesOf(path).map(([before]) => before)).toEqual(["1", "2", "3"]);
  fireEvent.click(within(row(path)).getByRole("button", { name: "Hide them" }));
  expect(under(path)).toBe("File removed · 3 linesShow them");
});

test.each([
  ["docs/search.png", "Image · 24 KB → 31 KB"],
  [
    "src/search/night.ts",
    "The commits of this change are not on this machine any more, so its lines cannot be shown.",
  ],
  ["data/names.json", "This change is too large to be shown here."],
  [
    "src/search/words.ts",
    "Renamed from src/search/terms.ts · No line of it changed",
  ],
  // The made-up server knows nothing of it: a file of a commit that the change as a whole lacks.
  [
    "docs/search.md",
    "The task's change as a whole has nothing in this file. A later commit undid or renamed it, or it came with the target branch.",
  ],
])("AC3: %s says in words what it is", async (path, words) => {
  await open("changes-files-kinds");
  await turn(path);
  expect(under(path)).toBe(words);
  expect(within(row(path)).queryByRole("table")).toBeNull();
  // Nothing serves a binary file as it was, so nothing offers to open it.
  expect(within(row(path)).queryByRole("button", { name: /^Open/ })).toBeNull();
});

test("AC3: a server that does not answer is said, and is asked again", async () => {
  let broken = true;
  await open("changes-files-kinds", (path) =>
    broken && path.includes("file-change?")
      ? new Response("{}", { status: 500 })
      : undefined,
  );
  fireEvent.click(arrow(INDEX));
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(under(INDEX)).toContain("did not answer with this change.");
  broken = false;
  fireEvent.click(
    within(row(INDEX)).getByRole("button", { name: "Try again" }),
  );
  await pass();
  expect(linesOf(INDEX)).toHaveLength(7);
});

test("a row says what became of its file, only the lines it has, and that it is binary", async () => {
  await open("changes-files-kinds");
  expect(row(SWAP).textContent).toContain("Aadded: src/search/swap.ts+53");
  expect(row(SWAP).textContent).not.toContain("−0");
  const image = "docs/search.png";
  expect(row(image).textContent).not.toMatch(/[+−]0/);
  await turn(image);
  expect(row(image).textContent).toContain("Binary");
  // The name still leads to the file.
  expect(within(row(INDEX)).getByRole("link").getAttribute("href")).toMatch(
    /editor\/open\?file=src%2Fsearch%2Findex\.ts$/,
  );
});

test("AC5: after the last part, and after closing from the end, the focus is on a control of the file", async () => {
  await open("changes-files-kinds");
  await turn(SWAP);
  const load = () => within(row(SWAP)).getByRole("button", { name: /^Load/ });
  load().focus();
  fireEvent.click(load());
  await pass();
  expect(document.activeElement).toBe(load());
  fireEvent.click(load());
  await pass();
  const close = within(row(SWAP)).getByRole("button", {
    name: `Close the lines of ${SWAP}`,
  });
  expect(document.activeElement).toBe(close);
  fireEvent.click(close);
  expect(under(SWAP)).toBeUndefined();
  expect(document.activeElement).toBe(arrow(SWAP));
});

test("the sizes of a binary file are said as a person reads them, and the side that is not there is not", () => {
  expect([0, 1023, 1024, 1536, 24_576, 1_048_575, 5_242_880].map(bytesText)) //
    .toEqual(["0 B", "1023 B", "1 KB", "1.5 KB", "24 KB", "1 MB", "5 MB"]);
  const file = {
    state: "binary",
    change: "changed",
    base: "a",
    head: "b",
    removed: 0,
  } as const;
  expect(
    binaryWords("a.zip", { ...file, bytes: { before: null, after: 2048 } }),
  ).toBe("Binary file added · 2 KB");
  expect(
    binaryWords("a.PNG", { ...file, bytes: { before: 10, after: null } }),
  ).toBe("Image removed · 10 B");
});

/** A commit of a repository. */
const commitIn = (repository: string) => ({
  repository,
  commit: "a",
  at: undefined,
  stage: undefined,
  url: undefined,
  title: undefined,
  paths: [],
  pathCount: 0,
});
const pull = (name: string) => `https://github.com/example-org/${name}/pull/1`;

test("the files of a pull request are asked for in the repository its address names", () => {
  const both = [
    commitIn("github:example-org/shop"),
    commitIn("example-org/docs"),
  ];
  expect(repositoryAt(both, pull("shop"))).toBe("github:example-org/shop");
  expect(repositoryAt(both, pull("docs"))).toBe("example-org/docs");
  expect(repositoryAt(both, pull("else"))).toBe("example-org/docs");
  expect(repositoryAt([], pull("shop"))).toBeUndefined();
});
