// @module-tag ordinary
/** The slots over the lanes, and what changes them, over the made-up server. */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FACTORY, open, pass, stateOf } from "./plans.testing.tsx";
import { Queue, type QueueData, queuePath } from "./queue-reads.ts";
import { slotsOf } from "./slots-model.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const made = (id: string) =>
  Queue.parse(stateOf(id).answers?.get(queuePath(FACTORY)));

async function board(id = "queue-board", more: Partial<QueueData> = {}) {
  const state = stateOf(id);
  const answers = new Map(state.answers);
  answers.set(queuePath(FACTORY), { ...made(id), ...more });
  const opened = await open("tasks", { ...state, answers });
  return {
    answers,
    /** Each act on the slots, without its factory and version. */
    acts: () =>
      opened.sent.map(([where, body]) => {
        const { factory: _, from: __, ...rest } = Object(body);
        return [where.replace("/api/act/queue/", ""), rest];
      }),
  };
}
const row = () => within(screen.getByRole("region", { name: "Slots" }));
const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass();
};
const cells = (queue: QueueData) => {
  const bar = slotsOf(queue)?.bar;
  return Object.fromEntries(
    [...(bar?.lanes ?? []), ...(bar?.kept ?? [])].map((part) => [
      part.name,
      part.cells.map((cell) =>
        cell === "used" || cell === "free" ? cell : `to ${cell.lentTo}`,
      ),
    ]),
  );
};

const marked = () =>
  [...document.querySelectorAll("[data-free]")].map((one) => [
    one.getAttribute("data-key"),
    one.getAttribute("title"),
  ]);

test("AC4: a slot of one lane that another uses is lent to it, and one kept for repairs never is", () => {
  expect(cells(made("queue-board"))).toEqual({
    Main: ["used", "used", "used", "used"],
    "Small fixes": ["used", "to Main"],
    Help: ["used", "free"],
  });
  expect(cells(made("queue-reserved"))).toEqual({
    Main: ["used", "used", "used"],
    "Small fixes": [],
    Help: ["to Main"],
    Benchmarks: ["to Small fixes"],
    "Automations and loops": ["used", "free"],
    "Repairs of main": ["free"],
  });
  // Without lanes the bar has tasks and other work.
  expect(Object.keys(cells(made("queue-pool")))).toEqual([
    "Tasks",
    "Benchmarks",
  ]);
});

test("AC1: the factory's number, a lane and a line send the number there shall be; of many quick steps the last", async () => {
  const { acts } = await board();
  fireEvent.click(
    row().getByRole("button", { name: "More slots in this factory" }),
  );
  await pass();
  await press("Fewer slots for Main");
  fireEvent.keyDown(
    row().getByRole("slider", { name: "Slots between Small fixes and Help" }),
    { key: "ArrowRight" },
  );
  await pass();
  expect(acts()).toEqual([
    ["slots", { what: "total", slots: 9 }],
    ["lane-slots", { lane: "Main", slots: 3 }],
    ["lane-slots", { lane: "Small fixes", with: "Help", slots: 3 }],
  ]);
  const more = screen.getByRole("button", { name: "More slots for Help" });
  for (let times = 0; times < 4; times += 1) fireEvent.click(more);
  await pass();
  expect(acts().at(-1)).toEqual(["lane-slots", { lane: "Help", slots: 6 }]);
});

test("AC2: other work runs on spare slots until some are reserved, and tasks keep one", async () => {
  const { slots } = made("queue-board");
  if (slots === undefined) throw new Error("no slots");
  const { acts } = await board("queue-board", {
    slots: { ...slots, total: 2 },
  });
  const other = () => row().getByRole("button", { name: /^Other work/ });
  expect(other().textContent).toBe("Other workSpare only");
  fireEvent.click(other());
  await pass();
  const asked = within(screen.getByRole("dialog", { name: "Reserve slots" }));
  expect(asked.getAllByRole("listitem").map((one) => one.textContent)).toEqual([
    "BenchmarksSpare only",
    "Automations and loopsSpare only",
    "Repairs of mainSpare only",
    "Tasks2 slots",
  ]);
  const more = asked.getByRole("button", {
    name: "More slots for Repairs of main",
  });
  fireEvent.click(more);
  // One is left, so a second press asks for nothing.
  fireEvent.click(more);
  await pass();
  expect(acts()).toEqual([["slots", { what: "repairs", slots: 1 }]]);
});

test("AC6: a change is announced with every number, as the server has them then", async () => {
  const { answers } = await board();
  const queue = made("queue-board");
  const [main, fixes, help] = queue.lanes;
  if (!main || !fixes || !help) throw new Error("no lanes");
  answers.set(queuePath(FACTORY), {
    ...queue,
    lanes: [{ ...main, slots: 5 }, { ...fixes, slots: 1 }, help],
  });
  await press("More slots for Main");
  expect(row().getByRole("status").textContent).toBe(
    "8 slots: Main 5 slots, Small fixes 1 slot, Help 2 slots",
  );
});

test("AC3: the task that starts in the next free slot is marked, also one that has begun and waits for a slot", async () => {
  await board();
  expect(marked()).toEqual([["Q-empty", "Next free slot"]]);
  cleanup();
  await board("queue-reserved");
  expect(marked()).toEqual([["Q-help", "Next free slot"]]);
});

test("who may not change the queue sees every number and no control of one", async () => {
  await board("queue-read-only");
  expect(row().queryAllByRole("slider")).toEqual([]);
  expect(row().queryByRole("button", { name: /^Other work/ })).toBeNull();
  expect(row().getByText("Spare only")).toBeDefined();
  expect(
    row()
      .getByRole("button", { name: "More slots in this factory" })
      .getAttribute("aria-disabled"),
  ).toBe("true");
  expect(
    screen.queryByRole("button", { name: "More slots for Main" }),
  ).toBeNull();
});
