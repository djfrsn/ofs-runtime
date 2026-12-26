// @module-tag ordinary
/**
 * What an opened stage of the timeline shows, by what the task recorded and never by the stage's
 * name: every stage here has a name that says nothing. Over the made-up server of the state
 * `opened-kinds`; its look, on a phone and by keyboard: `test/browser/next/task-opened.test.ts`.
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
import { openEarlier } from "./earlier.testing.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** The page; `change` is made to the server's answers about the task and what each visit did. */
async function open(
  state = "opened-kinds",
  change: (answer: string) => string = (answer) => answer,
) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  const ask: typeof services.ask = async (path, ...rest) => {
    const answer = await services.ask(path, ...rest);
    return /\/task\/[^/]+(\/course)?$/.test(path)
      ? new Response(change(await answer.text()))
      : answer;
  };
  render(<Shell services={{ ...services, ask }} />);
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  openEarlier();
  return services.addresses;
}

const list = () =>
  screen.getByRole("list", { name: "What happened, stage by stage" });

/** The block under the row of a stage, which is opened where it is not; `at` of a repeated one. */
async function opened(name: string, at = 0) {
  const row = within(list()).getAllByRole("button", {
    name: new RegExp(`^${name}: `),
  })[at];
  if (row === undefined) throw new Error(`no stage ${name}`);
  const before = blocks();
  if (row.getAttribute("aria-expanded") === "true")
    return blockAfter(row.closest("li"), name);
  fireEvent.click(row);
  await pass();
  // An earlier stage is taken out of the line of those before, to a place of its own.
  const [block] = blocks().filter((one) => !before.includes(one));
  if (block === undefined) throw new Error(`nothing under ${name}`);
  return block;
}

const blocks = () => [
  ...list().querySelectorAll<HTMLElement>(".ofs-block-row"),
];

function blockAfter(row: Element | null, name: string) {
  // Between the row of the stage and the block stand its workers.
  const workers = row?.nextElementSibling;
  const block =
    workers?.querySelector(".ofs-stage-worker") == null
      ? workers
      : workers.nextElementSibling;
  if (!(block instanceof HTMLElement) || !block.matches(".ofs-block-row"))
    throw new Error(`nothing under ${name}`);
  return block;
}

/** The parts of a block in the order they are read: what came of it, its rows, who did it. */
const said = (block: HTMLElement) => ({
  lead: block.querySelector(".ofs-block-lead")?.textContent,
  rows: [...block.querySelectorAll("dl > div")].map((row) =>
    [...row.children].map((part) => part.textContent),
  ),
  by: block.querySelector(".ofs-block-by")?.textContent?.trim(),
  order: [...(block.firstElementChild?.children ?? [])].map(
    ({ className }) => className,
  ),
});

const LINK = "ofs-block-link";
const LEAD = "ofs-block-lead";
const FACTS = "ofs-block-facts";
const FINDINGS = "ofs-block-findings";
const BY = "ofs-block-by";

test("agent work: its summary, the files it changed, then the model, the worker and the cost", async () => {
  await open();
  const { lead, rows, by, order } = said(await opened("Mull"));
  expect(lead).toBe("Built the index at night and swapped the two");
  expect(rows).toEqual([["Files", "3 +121 lines put in −3 lines taken away"]]);
  expect(by).toMatch(/^Opus 5\.6 ·.*· ?\$0\.42$/);
  expect(order).toEqual([LINK, LEAD, FACTS, BY]);
});

test("a review: its verdict, the criteria met, its findings, then the reviewer's model and the cost", async () => {
  await open();
  const { lead, rows, by, order } = said(await opened("Gaze"));
  expect(lead).toBe("Changes requested");
  expect(rows).toEqual([
    ["Criteria", "2 of 3 met"],
    ["Findings", "5 · 1 blocking"],
  ]);
  expect(by).toBe("gpt-terra · $0.31");
  expect(order).toEqual([LINK, LEAD, FACTS, FINDINGS, BY]);
});

test("a review nobody was assigned to names the model its visit ran on", async () => {
  await open("opened-kinds", (course) =>
    course.replaceAll(/"reviewer":\{[^}]*\},?/g, ""),
  );
  expect(said(await opened("Gaze")).by).toBe("sonnet · $0.31");
});

test("a delivery: its pull request, how that stands, and its checks", async () => {
  await open();
  const { lead, rows, by, order } = said(await opened("Ferry"));
  expect(lead).toBe("#132 Build the search index at night");
  expect(rows).toEqual([
    ["State", "Open"],
    ["CI", "2 of 3 passed"],
  ]);
  expect(by).toBeUndefined();
  expect(order).toEqual([LINK, LEAD, FACTS]);
});

test("a delivery that a conflict stopped says with how many files and what", async () => {
  await open("conflict");
  const { lead, rows } = said(await opened("Deliver"));
  expect(lead).toBe("Not delivered");
  expect(rows).toEqual([["Conflict", "2 files with main"]]);
});

test("a command: why it failed, what it wrote itself, and the times it ran", async () => {
  await open();
  const { lead, rows, order } = said(await opened("Crank"));
  expect(lead).toBe("The change fails the tests on the newest main");
  expect(rows).toEqual([
    ["Passed", "214"],
    ["Failed", "3"],
    ["Runs", "3 over 14m"],
  ]);
  expect(order).toEqual([LINK, LEAD, FACTS]);
});

test("a command whose end opened a gate again says which, though it succeeded", async () => {
  await open("landing-failed");
  expect(said(await opened("Land")).lead).toBe(
    "The gate ship was opened again",
  );
});

test("a person's answer: the question, the answer, the note, and who gave it", async () => {
  await open();
  const answer = {
    lead: "Does this go out today?",
    rows: [
      ["Answer", "Go ahead"],
      ["Note", "Watch the first build."],
    ],
    by: "sam",
    order: [LINK, LEAD, FACTS, BY],
  };
  expect(said(await opened("Nod"))).toEqual(answer);
  // The row of the gate opens to the same, under when it was answered and how long it waited.
  fireEvent.click(within(list()).getByRole("button", { name: /^blessing/ }));
  const gate = document.querySelector<HTMLElement>(".ofs-stage-gate-more");
  if (gate === null) throw new Error("the gate did not open");
  const block = gate.querySelector<HTMLElement>(".ofs-block");
  if (block?.parentElement == null) throw new Error("no block");
  const own = [...gate.querySelectorAll(".ofs-line-facts dt")];
  expect(own.map(({ textContent }) => textContent)).toEqual([
    "Answered",
    "Waited",
  ]);
  gate.querySelector(".ofs-line-facts")?.remove();
  expect(said(gate)).toEqual(answer);
});

test("a row with nothing to say is left out, as the findings of a review that found none", async () => {
  await open("opened-kinds", (course) =>
    course.replaceAll(/"evidence":"[^"]*"/g, '"evidence":""'),
  );
  const none = await opened("Gaze", 1);
  expect(said(none).lead).toBe("Approved");
  expect(said(none).rows).toEqual([["Criteria", "1 of 1 met"]]);
  expect(none.textContent).not.toMatch(/finding/i);
  // An agent that committed nothing has no row of files, so no rows at all.
  expect(said(await opened("Tinker")).order).toEqual([LINK, LEAD, BY]);
});

test("of more than four findings the first and the last are listed, and what is between opens in place", async () => {
  const addresses = await open();
  const at = addresses.current();
  const block = await opened("Gaze");
  const findings = () =>
    [...block.querySelectorAll(".ofs-block-finding")].map(
      (one) => one.textContent,
    );
  const first =
    "Blocks: The old index is deleted before the new one is whole. index.ts:42";
  const last = "The swap is tried once. index.ts:90";
  expect(findings()).toEqual([first, last]);
  const more = within(block).getByRole("button", { name: "3 more findings" });
  expect(more.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(more);
  expect(findings()).toHaveLength(5);
  expect(findings()[0]).toBe(first);
  expect(findings()[4]).toBe(last);
  expect(more.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(more);
  expect(findings()).toEqual([first, last]);
  expect(addresses.current()).toBe(at);
});

test.each([
  ["Mull", 1],
  ["Gaze", 2],
  ["Crank", 5],
  ["Nod", 6],
  ["Ferry", 7],
])("the whole block of %s is the one link to its page", async (name, n) => {
  const addresses = await open();
  const block = await opened(name);
  const links = within(block).getAllByRole("link");
  expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
    `Open ${name}`,
  ]);
  expect(block.textContent).not.toMatch(/view details|open stage/i);
  const [link] = links;
  if (link === undefined) throw new Error("no link");
  fireEvent.click(link);
  await pass();
  expect(addresses.current()).toMatch(
    new RegExp(`/tasks/t-odd1\\?stage=${n}$`),
  );
  // The page of a stage, of whatever kind: that of one that waits has no card.
  expect(document.querySelector(".ofs-visit-main")).not.toBeNull();
});

test("the arrow of a stage, folded or open, leads to its page, and a command has none (AC2)", async () => {
  const addresses = await open();
  const arrow = () =>
    within(list()).getByRole("link", { name: "Open stage, Mull" });
  const fold = () => within(list()).getByRole("button", { name: /^Mull: / });
  expect(fold().getAttribute("aria-expanded")).toBe("false");
  expect(arrow().getAttribute("href")).toMatch(/\/tasks\/t-odd1\?stage=1$/);
  await opened("Mull");
  expect(fold().getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(arrow());
  await pass();
  expect(addresses.current()).toMatch(/\/tasks\/t-odd1\?stage=1$/);
  expect(document.querySelector(".ofs-visit-main")).not.toBeNull();
  cleanup();
  await open();
  // No worker was at a command.
  expect(
    within(list()).queryByRole("link", {
      name: "Open stage, Crank",
    }),
  ).toBeNull();
});

test("a worker is its icon, which says its name on focus and opens the page; one on the robot keeps its name", async () => {
  const addresses = await open();
  const block = await opened("Mull");
  const worker = within(block).getByRole("img", { name: "Lifecycle worker" });
  expect(worker.textContent).toBe("");
  expect(worker.querySelector("img")?.width).toBe(16);
  expect(worker.querySelector("img")?.dataset["icon"]).toBe("lifecycle");
  expect(worker.tabIndex).toBe(0);
  fireEvent.focus(worker);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Lifecycle worker");
  const robot = await opened("Tinker");
  expect(said(robot).by).toContain("Tinker worker");
  fireEvent.click(worker);
  await pass();
  expect(addresses.current()).toMatch(/\?stage=1$/);
});

test("the message box and the closed row of a stage name a worker in words", async () => {
  await open("opened-kinds");
  const line = list().querySelector(".ofs-stage-worker");
  expect(line?.querySelector("button")?.textContent).toMatch(
    /^Lifecycle worker/,
  );
  // The task has ended, and its box still says whom a message would have gone to.
  const box = screen.getByRole("region", { name: /^Reply to/ });
  expect(box.getAttribute("aria-label")).toBe("Reply to Gaze worker");
  const to = box.querySelector(".ofs-reply-to");
  expect(to?.textContent).toBe("ToGaze worker");
  expect(to?.querySelector("img")?.dataset["icon"]).toBe("reviewer");
  expect(to?.querySelector("img")?.width).toBe(16);
});

test("the card of the stages is called Stages, and a review has the eye whatever its name", async () => {
  await open();
  screen.getByRole("region", { name: "Stages" });
  const icon = (name: string) =>
    [...list().querySelectorAll(".ofs-stage-row")]
      .find((row) => row.querySelector(".ofs-stage-name")?.textContent === name)
      ?.querySelector(".ofs-stage-tile path")
      ?.getAttribute("d");
  const eye = icon("Gaze");
  expect(eye).toBeDefined();
  expect(eye).not.toBe(icon("Mull"));
  cleanup();
  await open("review-loop");
  expect(icon("Review")).toBe(eye);
});
