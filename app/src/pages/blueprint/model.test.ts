// @module-tag ordinary
/** What the drawing shows of what is chosen, pointed at and switched on. */
import { expect, test } from "vitest";
import { LANDING, NESTED } from "./layout/blueprints.ts";
import { layoutBlueprint } from "./layout/layout.ts";
import { readBlueprint } from "./layout/routes.ts";
import {
  chosenOf,
  diagramOf,
  listed,
  nowAt,
  plural,
  tasksText,
  type View,
} from "./model.ts";
import { madeUpLive } from "./seed.ts";

const reads = readBlueprint(LANDING);
const drawing = layoutBlueprint(LANDING);
const shown = (view: View) => diagramOf(LANDING, reads, drawing, view);
const at = (id: string) => chosenOf(LANDING, id);
const ids = (view: View, state?: string) =>
  shown(view)
    .lines.filter((line) => state === undefined || line.state === state)
    .map((line) => line.id)
    .toSorted();

test("at first only the path and the detours have lines", () => {
  expect(ids({})).toEqual(
    drawing.lines
      .filter((line) => line.look !== "other")
      .map((line) => line.id)
      .toSorted(),
  );
});

test("with all routes shown every line is there, a limit's dashed, and no stage has moved", () => {
  const all = shown({ all: true });
  expect(all.lines).toHaveLength(drawing.lines.length);
  expect(all.nodes).toEqual(shown({}).nodes);
  expect(
    all.lines.filter((line) => line.dashed).map((line) => line.id),
  ).toEqual(["root:land>merge", "root:implement>deliver:limit:other"]);
  expect(all.lines.map((line) => line.id)).toContain(
    "root:deliver>implement:other",
  );
});

test("a chosen stage: the routes that leave it are strong, also those not drawn before, and their ends are marked", () => {
  const view = { chosen: at("stage:land") };
  expect(ids(view, "strong")).toEqual([
    "root:land>end",
    "root:land>implement:other",
    "root:land>mend",
    "root:land>merge",
    "root:land>ship:other",
  ]);
  expect(
    shown(view)
      .nodes.filter((node) => node.near)
      .map((node) => node.id),
  ).toEqual([
    "stage:implement",
    "stage:ship",
    "stage:mend",
    "stage:merge",
    "end:root",
  ]);
});

test("the route that is pointed at has the strongest line, and is drawn for that", () => {
  const view = { chosen: at("stage:land"), pointed: "root:review:0" };
  expect(ids(view, "pointed")).toEqual(["root:review>implement:other"]);
  expect(shown(view).lines.at(-1)?.state).toBe("pointed");
});

test("a card's marks: ways back and ahead, whether a person decides, and the tasks at it", () => {
  const live = madeUpLive(LANDING);
  const node = (name: string) =>
    shown({ live }).nodes.find((one) => one.id === `stage:${name}`);
  expect(node("land")).toMatchObject({ back: 2, ahead: 0, decides: false });
  expect(node("deliver")).toMatchObject({ back: 1, ahead: 2 });
  expect(node("ship")).toMatchObject({ decides: true, waiting: 1, running: 0 });
  // It names where it goes next, so that is no way ahead of anything.
  expect(node("broken")).toMatchObject({
    ahead: 0,
    next: { lines: ["Implement"] },
  });
  // Its gate asks only when the agent needs it, so the card says nothing of it.
  expect(node("implement")).toMatchObject({ decides: false, running: 2 });
  expect(nowAt(new Set(["mend"]), live)).toEqual({ running: 0, waiting: 0 });
});

test("a closed scope says how many stages it holds, and what is at them", () => {
  const live = madeUpLive(NESTED);
  const node = (closed: readonly string[]) =>
    diagramOf(
      NESTED,
      readBlueprint(NESTED),
      layoutBlueprint(NESTED, { closed: new Set(closed) }),
      { live },
    ).nodes.find((one) => one.id === "stage:work");
  expect(node(["work"])).toMatchObject({
    drawn: "card",
    open: false,
    note: "5 stages",
    running: 3,
    waiting: 1,
  });
  expect(node([])).toMatchObject({ drawn: "box", open: true, running: 0 });
});

test("an address of a route, as the page gave before, chooses the stage it leaves", () => {
  expect(at("root:land:2")).toMatchObject({ id: "stage:land" });
  expect(at("root:start:0")).toMatchObject({ id: "start:root" });
  expect(at("gate:ship/ship")).toMatchObject({
    id: "stage:ship",
    gate: { name: "ship" },
  });
  expect(at("stage:gone")).toBeUndefined();
  expect(at("gate:ship/gone")).toBeUndefined();
});

const names = (plan: typeof NESTED) =>
  listed(plan, readBlueprint(plan)).map(({ title, rows }) => [
    title,
    ...rows.map((row) => `${row.depth} ${row.name}`),
  ]);

test("the stages in the drawing's parts, what a scope holds after it and set in", () => {
  expect(names(LANDING)).toEqual([
    [
      "Path",
      "0 Implement",
      "0 Review",
      "0 Pages changed",
      "0 Deliver",
      "0 Ship",
      "0 Land",
    ],
    ["Detours", "0 Mended", "0 Walkthrough", "0 Mend", "0 Merge"],
    ["Other starts", "0 Criteria", "0 Broken"],
  ]);
  expect(names(NESTED)).toEqual([
    [
      "Path",
      "0 Research",
      "0 Work",
      "1 Triage",
      "1 Spec",
      "1 Implement",
      "1 Security check",
      "1 Review",
      "0 Ship",
    ],
  ]);
});

test("the words for how many", () => {
  expect(plural(1, "stage")).toBe("1 stage");
  expect(plural(0, "stage")).toBe("0 stages");
  expect(tasksText(1)).toBe("1 task");
  expect(tasksText(999)).toBe("999 tasks");
  expect(tasksText(12_340)).toBe("12.3k tasks");
  expect(tasksText(250_000)).toBe("250k tasks");
});
