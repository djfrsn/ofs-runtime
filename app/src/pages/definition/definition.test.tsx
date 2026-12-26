/** What the Factory definition page says, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { switchExperimental } from "../../shell/experimental.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { FACTORY } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`definition/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./definition.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const tree = () => screen.getByRole("navigation", { name: "Repository files" });

test("the files as a tree, the first of them open as text, and where they are from", async () => {
  await open("files");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Factory definition",
  );
  expect(tree().querySelector('[aria-current="true"]')?.textContent).toBe(
    "factory.yaml",
  );
  expect(
    within(tree()).getByRole("button", { name: /benchmarks/ }).textContent,
  ).toBe("benchmarks3 files");
  const text = screen.getByRole("region", { name: "factory.yaml" });
  expect(text.querySelectorAll(".kit-code-line")).toHaveLength(52);
  expect(text.querySelector('[data-token="key"]')?.textContent).toBe("ofs");
  const facts = main().querySelector(".kit-file-facts")?.textContent;
  expect(facts).toBe(
    "Factory: storefrontBranch: mainValid · ofs 0.0.0-made-upWatching for changes·read 2m ago",
  );
  expect(main().textContent).toContain("52 linesRead-onlyCopy path");
  const found = within(screen.getByRole("list", { name: "Found" }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);
  expect(found).toEqual([
    "No error in the factory's files",
    "4 stages in the blueprint",
    "5 workers resolved",
    "3 stage prompts found",
    "1 scorer file found",
    "1 automation file found",
    "3 benchmark files found",
  ]);
});

test("what would change something or is not served is drawn and off", async () => {
  await open("warning");
  const editor = screen.getByRole("button", { name: "Open in editor" });
  expect(editor.getAttribute("aria-disabled")).toBe("true");
  const watching = screen.getByText("Watching for changes");
  expect(watching.getAttribute("aria-disabled")).toBe("true");
  fireEvent.focus(watching);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
  expect(main().textContent).toContain("1 warning");
  const finding = within(
    screen.getByRole("list", { name: "Findings" }),
  ).getByRole("listitem");
  expect(finding.textContent).toContain(
    "Warning: workers/reviewer/worker.md /x-rolethe role reviewer is not mapped on this machine role-unmapped",
  );
  expect(
    within(finding).getByRole("button").getAttribute("aria-disabled"),
  ).toBe("true");
});

test("a file is chosen in the tree and named in the address; its text is never markup", async () => {
  const opened = await open("files");
  const file = tree().querySelector('[title="workers/implementer/worker.md"]');
  if (file === null) throw new Error("the file is not in the tree");
  fireEvent.click(file);
  await pass();
  expect(opened.services.addresses.current()).toBe(
    `/${FACTORY.id}/definition?file=workers%2Fimplementer%2Fworker.md`,
  );
  const text = screen.getByRole("region", {
    name: "workers/implementer/worker.md",
  });
  expect(text.textContent).toContain(
    "<script>this is text, never markup</script>",
  );
  expect(text.querySelector("script")).toBeNull();
});

test("a file in a folder that is closed at first is shown with its folder open", async () => {
  await open("in-a-closed-folder");
  expect(
    tree().querySelector('[aria-current="true"]')?.getAttribute("title"),
  ).toBe("benchmarks/checkout/tasks/rounding.yaml");
});

test("files that are behind the remote branch are a warning: how many commits and since when", async () => {
  await open("behind");
  expect(main().querySelector(".kit-file-facts")?.textContent).toContain(
    "1 warning",
  );
  const finding = within(
    screen.getByRole("list", { name: "Findings" }),
  ).getByRole("listitem");
  expect(finding.textContent).toContain(
    "Warning: the factory's files are old: behind origin/main since 2026-01-12 09:10 UTC by 4 commits",
  );
});

test("errors are counted in place of Valid, and each is a finding", async () => {
  await open("errors");
  expect(main().querySelector(".kit-file-facts")?.textContent).toContain(
    "1 error · ofs 0.0.0-made-up1 warning",
  );
  expect(
    within(screen.getByRole("list", { name: "Findings" })).getAllByRole(
      "listitem",
    ),
  ).toHaveLength(2);
  expect(screen.getByRole("list", { name: "Found" }).textContent).not.toContain(
    "No error",
  );
});

test("a file the server does not show, and a name that is not among the files", async () => {
  await open("file-gone");
  expect(main().textContent).toContain(
    "This file is not among the factory's files.",
  );
  cleanup();
  await open("not-listed");
  expect(main().textContent).toContain(
    "This file is not among the factory's files.",
  );
  expect(tree().querySelector('[aria-current="true"]')).toBeNull();
});

test("no files, a folder that cannot be read, a server that has not answered", async () => {
  await open("empty");
  expect(main().textContent).toContain(
    "This factory has no file that defines it.",
  );
  cleanup();
  await open("folder-unreadable");
  expect(main().textContent).toContain(
    "The folder of this factory cannot be read, so there are no files to show.the folder of this factory is not there",
  );
  cleanup();
  await open("loading");
  expect(main().querySelector('[role="status"]')?.textContent).toBe(
    "Loading the files",
  );
});

test("the files are named by the core of the factory, and by scorers and benchmarks while those are shown", async () => {
  const { services } = await open("files");
  expect(main().textContent).toContain(
    "define this factory: blueprint, workers and automations.",
  );
  // The files that are there are listed all the same.
  expect(within(tree()).getByRole("button", { name: /scorers/ })).toBeDefined();
  act(() => switchExperimental(services.openStorage, true));
  expect(main().textContent).toContain(
    "define this factory: blueprint, workers, scorers, automations and benchmarks.",
  );
});
