// @module-tag ordinary
/** The queue over the plans on the Tasks page, over the frame's made-up server. */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  button,
  FACTORY,
  heads,
  isOpen,
  main,
  open,
  pass,
  row,
  stateOf,
} from "./plans.testing.tsx";
import { plansPath } from "./reads.ts";
import { QUEUED } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const queue = () => within(screen.getByRole("region", { name: "Queue" }));
/** The rows of a list of a lane: its name, how it stands and its mark. */
const rowsOf = (list: string) =>
  [
    ...queue()
      .getByRole("list", { name: list })
      .querySelectorAll(":scope > li"),
  ].map((one) => [
    one.querySelector(".ofs-plans-next-to")?.textContent,
    one.querySelector(".ofs-plans-standing")?.textContent,
    one.querySelector("[role=img]")?.getAttribute("aria-label"),
  ]);
const TAGS = "Tags first, then outline and small fixes";
const queueRow = (title: string) => {
  const found = queue()
    .getAllByText(title)
    .find((one) => one.matches(".ofs-plans-next-to"))
    ?.closest("li");
  if (!found) throw new Error(`no row ${title}`);
  return found;
};

/** jsdom scrolls nothing: which row is brought into view. */
function scrolled() {
  const rows: (string | undefined)[] = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    if (this instanceof HTMLElement) rows.push(this.dataset["key"]);
  };
  return rows;
}

/** The row that has the focus. */
const focused = () => {
  const { activeElement: at } = document;
  if (!(at instanceof HTMLElement)) throw new Error("no focus");
  return [at.dataset["at"], at.dataset["key"], at.dataset["marked"]];
};

test("AC1: a lane has what needs the person, what runs, then what is next in the written order, and how many more", async () => {
  await open("tasks", stateOf("plans-queue"));
  expect(rowsOf("Palette, now")).toEqual([
    ["Highlight the matching letters", "Local machine", "Running"],
  ]);
  expect(rowsOf("Palette, next")).toEqual([
    ["Keep results while typing", "Ready", "Not started"],
  ]);
  expect(rowsOf(`${TAGS}, now`)).toEqual([
    ["Match note tags", "Needs youHolds up 2", "Needs you"],
    ["Choose the words", "Needs you", "Needs you"],
    ["Search inside notes", "Local machine", "Running"],
  ]);
  const next = [
    ["Filter by folder", "After Search inside notes", "Waiting for a task"],
    [
      "List the notes with a tag",
      "After Match note tags",
      "Waiting for a task",
    ],
    [
      "Rename from the palette",
      "After Match note tags+2",
      "Waiting for a task",
    ],
    // One of another machine takes the place of none of the three.
    ["Colour a tag", "Ready", "Not started"],
  ];
  expect(rowsOf(`${TAGS}, next`)).toEqual(next);
  const more = queue().getByRole("button", { name: "5 more" });
  fireEvent.click(more);
  expect(rowsOf(`${TAGS}, next`)).toHaveLength(9);
  expect(rowsOf(`${TAGS}, next`)).toContainEqual([
    "Underline typos",
    "On Windows PC",
    "On another machine",
  ]);
  fireEvent.click(queue().getByRole("button", { name: "Show fewer" }));
  expect(rowsOf(`${TAGS}, next`)).toEqual(next);
});

test("AC2: a task that waits names the first and how many more, which open with the state of each", async () => {
  await open("tasks", stateOf("plans-queue"));
  const waits = within(queueRow("Rename from the palette"));
  expect(waits.queryAllByRole("listitem")).toEqual([]);
  fireEvent.click(waits.getByRole("button", { name: "2 more" }));
  expect(
    waits
      .getAllByRole("listitem")
      .map((one) => [
        within(one).queryByRole("img")?.getAttribute("aria-label"),
        one.textContent,
      ]),
  ).toEqual([
    ["Needs you", "Match note tags"],
    ["Running", "Highlight the matching letters"],
    [undefined, "X-elsewhere"],
  ]);
});

test("AC3: a task that needs the person stands out, says what it holds up, and opens its own page", async () => {
  await open("tasks", stateOf("plans-queue"));
  const tags = queueRow("Match note tags");
  expect(tags.dataset["mark"]).toBe("person");
  expect(tags.textContent).toContain("Holds up 2");
  expect(queueRow("Choose the words").textContent).not.toContain("Holds up");
  const link = within(tags).getByRole("link");
  expect(link.getAttribute("href")).toBe(`/${FACTORY}/tasks/t-gate`);
});

test("AC4: a task of the queue is found in its plan, and from there in the queue again, also in a folded lane", async () => {
  await open("tasks", stateOf("plans-queue"));
  const rows = scrolled();
  // The last of a lane that is open now and folded later, in a plan that is closed.
  fireEvent.click(queue().getByRole("button", { name: "5 more" }));
  expect(isOpen(/Catch typos/)).toBe(false);
  fireEvent.click(button(/^Show Add to the dictionary in the plan$/));
  await pass();
  expect(isOpen(/Catch typos/)).toBe(true);
  expect(isOpen(/Spellcheck/)).toBe(true);
  expect(focused()).toEqual(["plan", "X-typo-2", "true"]);
  expect(rows).toEqual(["X-typo-2"]);
  fireEvent.click(queue().getByRole("button", { name: "Show fewer" }));
  expect(rowsOf(`${TAGS}, next`)).toHaveLength(4);
  fireEvent.click(button(/^Show Add to the dictionary in Queue$/));
  await pass();
  expect(focused()).toEqual(["queue", "X-typo-2", "true"]);
  expect(rows).toEqual(["X-typo-2", "X-typo-2"]);
  expect(main().querySelectorAll("[data-marked]")).toHaveLength(1);
  // One that is not hidden folds nothing open.
  fireEvent.click(queue().getByRole("button", { name: "Show fewer" }));
  fireEvent.click(button(/^Show Colour a tag in Queue$|Tag pages/));
  fireEvent.click(button(/^Show Colour a tag in Queue$/));
  await pass();
  expect(focused()).toEqual(["queue", "X-colour", "true"]);
  expect(rowsOf(`${TAGS}, next`)).toHaveLength(4);
  // A task that has not begun has no page: its name leads to the plan too.
  fireEvent.click(within(queueRow("Colour a tag")).getByText("Colour a tag"));
  await pass();
  expect(focused()).toEqual(["plan", "X-colour", "true"]);
  // What is not in the queue has no way there.
  expect(
    screen.queryByRole("button", { name: /^Show Part 5 in Queue/ }),
  ).toBeNull();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

test("AC5: with the runner stopped the queue says so, and what had begun is paused in both places", async () => {
  await open("tasks", stateOf("plans-queue-stopped"));
  expect(queue().getByText("Runner stopped")).toBeTruthy();
  expect(rowsOf("Palette, now")).toEqual([
    ["Highlight the matching letters", "Paused", "Paused"],
  ]);
  expect(rowsOf(`${TAGS}, now`)).toEqual([
    ["Choose the words", "Needs you", "Needs you"],
    ["Match note tags", "Paused", "Paused"],
    ["Search inside notes", "Paused", "Paused"],
  ]);
  expect(rowsOf("Palette, next")).toEqual([
    ["Keep results while typing", "Ready", "Not started"],
  ]);
  // The group of a paused task is open in the list, with the same word.
  expect(isOpen(/Palette/)).toBe(true);
  for (const key of ["X-tags", "X-letters", "X-inside"])
    expect(row(key).getByRole("img", { name: "Paused" })).toBeTruthy();
  cleanup();
  await open("tasks", stateOf("plans-queue"));
  expect(queue().queryByText("Runner stopped")).toBeNull();
});

test("AC6: an order that cannot be used is named with its line and the task, and the plans stand there", async () => {
  await open("tasks", stateOf("plans-queue-unread"));
  expect(screen.getByRole("region", { name: "Queue" }).textContent).toBe(
    "Queuenext.yaml can’t be readLine 12: X-gone isn’t in the plan",
  );
  expect(heads()).toHaveLength(7);
});

test("AC7: without an order there is the list alone, and a lane without a task says so", async () => {
  await open("tasks", stateOf("plans"));
  expect(screen.queryByRole("region", { name: "Queue" })).toBeNull();
  expect(screen.queryByRole("button", { name: /in Queue$/ })).toBeNull();
  cleanup();
  await open("tasks", stateOf("plans-queue-empty"));
  expect(queue().getByText("Nothing queued")).toBeTruthy();
});

test("AC8: the queue follows what lands and a new order, and what was opened stays open", async () => {
  const answers = new Map(QUEUED);
  const { tell } = await open("tasks", {
    name: "x",
    at: "tasks?tab=plans",
    answers,
  });
  fireEvent.click(queue().getByRole("button", { name: "5 more" }));
  fireEvent.click(
    within(queueRow("Rename from the palette")).getByRole("button", {
      name: "2 more",
    }),
  );
  const answer = JSON.parse(JSON.stringify(QUEUED.get(plansPath(FACTORY))));
  const [palette, outline, tags] = answer.queue.lanes;
  // One landed, and the lanes and the tasks of one have another order.
  tags.tasks = tags.tasks
    .filter((key: string) => key !== "X-folder")
    .toReversed();
  answer.queue.lanes = [tags, palette, outline];
  answers.set(plansPath(FACTORY), answer);
  await tell("plans", { factoryId: FACTORY });
  const next = rowsOf(`${TAGS}, next`);
  expect(next).toHaveLength(8);
  expect(next[0]?.[0]).toBe("Add to the dictionary");
  expect(queue().queryByText("Filter by folder")).toBeNull();
  expect(
    within(queueRow("Rename from the palette")).getAllByRole("listitem"),
  ).toHaveLength(3);
});

test("AC5: a runner that stops is seen without a reload, though nothing tells of it", async () => {
  const answers = new Map(QUEUED);
  await open("tasks", { name: "x", at: "tasks?tab=plans", answers });
  for (const [path, answer] of stateOf("plans-queue-stopped").answers ?? [])
    answers.set(path, answer);
  await pass(31_000);
  expect(queue().getByText("Runner stopped")).toBeTruthy();
});
