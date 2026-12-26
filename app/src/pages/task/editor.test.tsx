/**
 * The name of a file on the page of a task, over its made-up server: the way to it in the editor,
 * the way to it on its forge, and why it leads nowhere. Nothing here opens an editor.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { firstReviewAsked } from "./review-asked.testing.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** The page in a state, and what it asks its server; `answer` takes the place of some answers. */
async function open(
  state: string,
  answer: (path: string) => Response | undefined = () => undefined,
) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const asked: string[] = [];
  const ask = async (path: string) => {
    asked.push(path);
    return answer(path) ?? firstReviewAsked(server.services.ask)(path);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./task.tsx"));
  await pass();
  return asked;
}

/** Opens a finding of a review, or a list, by what its line says. */
const unfold = (name: RegExp | string) =>
  fireEvent.click(screen.getByRole("button", { name }));

/** The review in the question of that state; its blocker is open with it. */
const unfoldReview = async () => {
  unfold("Review");
  // The way to a file is asked for when there is one to show.
  await pass();
};

const OPEN_42 =
  "/api/task/t-pull4/editor/open?file=src%2Fjobs%2Findex.ts&line=42";

test("a finding's file is a link that has the server open it at its line, and leaves the page where it is", async () => {
  const asked = await open("review-loop");
  await unfoldReview();
  const link = screen.getByRole("link", {
    name: "src/jobs/index.ts:42 Open in editor",
  });
  expect(link.getAttribute("href")).toBe(OPEN_42);
  expect(link.title).toBe("Open src/jobs/index.ts:42 in VS Code");
  expect(asked).not.toContain(OPEN_42);
  // False: the browser is kept from following it.
  expect(fireEvent.click(link)).toBe(false);
  await pass();
  expect(asked.filter((path) => path === OPEN_42)).toHaveLength(1);
  expect(screen.queryByText("Not opened")).toBeNull();
});

test("the middle button opens the file as a click does, and no tab; the right one asks for nothing", async () => {
  const asked = await open("review-loop");
  await unfoldReview();
  const link = screen.getByRole("link", {
    name: "src/jobs/index.ts:42 Open in editor",
  });
  const press = (button: number) =>
    fireEvent(
      link,
      new MouseEvent("auxclick", { button, bubbles: true, cancelable: true }),
    );
  expect(press(2)).toBe(true);
  await pass();
  expect(asked).not.toContain(OPEN_42);
  expect(press(1)).toBe(false);
  await pass();
  expect(asked.filter((path) => path === OPEN_42)).toHaveLength(1);
});

test("a file that cannot be opened is text that says why, by its tooltip", async () => {
  await open("review-loop");
  await unfoldReview();
  unfold(/The swap is not covered/);
  expect(screen.queryByRole("link", { name: /swap\.ts/ })).toBeNull();
  const name = screen.getByText("src/search/swap.ts:118");
  expect(name.tabIndex).toBe(0);
  fireEvent.click(name);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe(
    "src/search/swap.ts:118The task's workspace has no such file now.",
  );
});

test("what the server says when it does not open the file is said on the page", async () => {
  await open("review-loop", (path) =>
    path === OPEN_42
      ? new Response(
          JSON.stringify({ error: "The task's workspace was removed." }),
          { status: 409 },
        )
      : undefined,
  );
  await unfoldReview();
  fireEvent.click(
    screen.getByRole("link", {
      name: "src/jobs/index.ts:42 Open in editor",
    }),
  );
  await pass();
  expect(screen.getByText("Not opened")).toBeTruthy();
  expect(screen.getByText("The task's workspace was removed.")).toBeTruthy();
});

const files = () =>
  within(screen.getByRole("region", { name: "Files changed" }));

test("a changed file opens in the editor, and one that is not there leads to its change on the forge", async () => {
  await open("changes-files");
  unfold("Files changed");
  await pass();
  expect(
    files()
      .getAllByRole("link")
      .map((link) => link.getAttribute("href")),
  ).toEqual([
    "/api/task/t-pull1/editor/open?file=src%2Fsearch%2Findex.ts",
    "/api/task/t-pull1/editor/open?file=src%2Fsearch%2Fswap.ts",
    expect.stringMatching(
      /^https:\/\/github\.com\/example-org\/storefront\/pull\/132\/files#diff-[0-9a-f]{64}$/,
    ),
    "/api/task/t-pull1/editor/open?file=test%2Fsearch%2Fswap.test.ts",
    "/api/task/t-pull1/editor/open?file=docs%2Fsearch.md",
  ]);
  const forge = files().getByRole("link", { name: /night\.ts/ });
  expect(forge.getAttribute("target")).toBe("_blank");
  fireEvent.focus(forge);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toContain(
    "The task's workspace has no such file now. This leads to it on its forge.",
  );
});

test("on the forge a finding leads to its line", async () => {
  const forge =
    "https://github.com/example-org/storefront/pull/9/files#diff-0f";
  await open("review-loop", (path) =>
    path.endsWith("/editor")
      ? new Response(
          JSON.stringify({
            files: [{ file: "src/jobs/index.ts", why: "Removed.", forge }],
          }),
        )
      : undefined,
  );
  await unfoldReview();
  const link = screen.getByRole("link", { name: /^src\/jobs\/index\.ts:42/ });
  expect(link.getAttribute("href")).toBe(`${forge}R42`);
});

test("without a workspace and without a forge no changed file is a link", async () => {
  await open("changes-files-log");
  unfold("Files changed");
  await pass();
  expect(files().queryAllByRole("link")).toEqual([]);
  const [name] = files().getAllByText(
    (_, part) => part?.textContent === "src/search/index.ts",
    { selector: "[tabindex]" },
  );
  expect(name?.tabIndex).toBe(0);
});

test("a server that opens no file leaves the names as text", async () => {
  await open("review-loop", (path) =>
    path.endsWith("/editor") ? new Response("{}", { status: 404 }) : undefined,
  );
  await unfoldReview();
  const name = screen.getByText("src/jobs/index.ts:42");
  expect(name.closest("a")).toBeNull();
  expect(name.tabIndex).toBe(-1);
});
