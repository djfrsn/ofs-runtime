import { expect, test } from "vitest";
import { anyBlueprint } from "./any-blueprint.ts";
import {
  FORTY,
  LANDING,
  madeUpBlueprint,
  madeUpGate,
  madeUpStage,
  NESTED,
  THREE,
  TWENTY,
} from "./blueprints.ts";
import { problemsOf } from "./check.ts";
import type { Drawing, DrawnLine } from "./geometry.ts";
import { METRICS } from "./geometry.ts";
import { layoutBlueprint } from "./layout.ts";

const CASES = [
  ["three stages", THREE],
  ["a nested scope", NESTED],
  ["a factory that lands its work", LANDING],
  ["twenty stages", TWENTY],
  ["forty stages", FORTY],
] as const;
const PHONE = 375;

const nodeOf = (drawing: Drawing, id: string) => {
  const node = drawing.nodes.find((one) => one.id === id);
  if (node === undefined) throw new Error(`no ${id}`);
  return node;
};
const stageOf = (drawing: Drawing, name: string) =>
  nodeOf(drawing, `stage:${name}`);
const lineOf = (drawing: Drawing, id: string) =>
  drawing.lines.find((line) => line.id === id);

test.each(CASES)("%s: nothing is wrong with the drawing", (_name, plan) => {
  expect(problemsOf(layoutBlueprint(plan), plan)).toEqual([]);
});

test.each(CASES)("%s: nor with it in a narrow window", (_name, plan) => {
  const drawing = layoutBlueprint(plan, { narrow: PHONE });
  expect(problemsOf(drawing, plan)).toEqual([]);
  expect(drawing.width).toBeLessThanOrEqual(PHONE);
});

test.each(CASES)("%s: is drawn the same each time", (_name, plan) => {
  const again = layoutBlueprint(structuredClone(plan));
  expect(again).toEqual(layoutBlueprint(plan));
});

test("nothing is wrong with a drawing whatever leads where", () => {
  const wrong = Array.from({ length: 300 }, (_, seed) => {
    const plan = anyBlueprint(seed + 1);
    return [undefined, PHONE].flatMap((narrow) =>
      problemsOf(layoutBlueprint(plan, { narrow }), plan).map(
        (problem) => `${seed + 1} ${narrow ?? "wide"}: ${problem}`,
      ),
    );
  });
  expect(wrong.flat()).toEqual([]);
});

test("the path stands in one column from the start to the end, one line between two", () => {
  const drawing = layoutBlueprint(LANDING);
  const path = [
    "start:root",
    ...["implement", "review", "pages-changed", "deliver", "ship", "land"].map(
      (name) => `stage:${name}`,
    ),
    "end:root",
  ].map((id) => nodeOf(drawing, id));
  expect(new Set(path.map((node) => node.x + node.w / 2)).size).toBe(1);
  const tops = path.map((node) => node.y);
  expect(tops).toEqual(tops.toSorted((a, b) => a - b));
  const lines = drawing.lines.filter((line) => line.look === "path");
  expect(lines).toHaveLength(path.length - 1);
  expect(lines.every((line) => line.points.length === 2)).toBe(true);
});

test("a detour stands beside the path, between what it leaves and where it joins again", () => {
  const drawing = layoutBlueprint(LANDING);
  const [implement, mended, review] = ["implement", "mended", "review"].map(
    (name) => stageOf(drawing, name),
  );
  if (!implement || !mended || !review) throw new Error("a stage is missing");
  expect(mended.x).toBeGreaterThan(implement.x + implement.w);
  expect(mended.y).toBeGreaterThan(implement.y + implement.h);
  expect(mended.y + mended.h).toBeLessThan(review.y);
  expect(mended).toMatchObject({ w: METRICS.smallW, small: true });
  expect(
    drawing.lines.flatMap(({ id, look }) => (look === "detour" ? [id] : [])),
  ).toEqual([
    "root:implement>mended",
    "root:pages-changed>walkthrough",
    "root:land>merge",
    "root:land>mend",
    "root:mended>review",
    "root:walkthrough>deliver",
    "root:merge>end",
    "root:mend>end",
  ]);
});

/** The straight parts of a line, each from its upper left to its lower right. */
const stretches = ({ points }: DrawnLine) =>
  points.slice(1).map((to, at) => {
    const from = points[at] ?? to;
    return {
      left: Math.min(from.x, to.x),
      right: Math.max(from.x, to.x),
      top: Math.min(from.y, to.y),
      end: Math.max(from.y, to.y),
    };
  });

/** Whether two lines cross: a stretch across and one down with a point in both. */
function cross(a: DrawnLine, b: DrawnLine): boolean {
  return stretches(a).some((one) =>
    stretches(b).some(
      (two) =>
        one.left <= two.right &&
        two.left <= one.right &&
        one.top <= two.end &&
        two.top <= one.end,
    ),
  );
}

test("of two detours the one with fewer side routes is first, both on one line out, and no route back crosses it", () => {
  // The file names `mend` first.
  const drawing = layoutBlueprint(LANDING);
  const [land, merge, mend] = ["land", "merge", "mend"].map((name) =>
    stageOf(drawing, name),
  );
  if (!land || !merge || !mend) throw new Error("a stage is missing");
  expect(merge.x + merge.w + METRICS.column).toBe(mend.x);
  const toMerge = lineOf(drawing, "root:land>merge");
  const toMend = lineOf(drawing, "root:land>mend");
  if (!toMerge || !toMend) throw new Error("a line is missing");
  expect([toMerge.dashed, toMend.dashed]).toEqual([true, false]);
  expect(toMerge.points[0]).toEqual(toMend.points[0]);
  expect(toMerge.points[1]?.y).toBe(toMend.points[1]?.y);
  const back = drawing.lines.filter((line) => line.id.startsWith("root:mend>"));
  const others = back.filter((line) => line.look === "other");
  expect(others).toHaveLength(2);
  for (const line of others) {
    // It leaves at the right.
    expect(line.points[0]?.x).toBe(mend.x + mend.w);
    for (const id of ["root:land>merge", "root:merge>end"]) {
      const other = lineOf(drawing, id);
      expect(other !== undefined && cross(line, other)).toBe(false);
    }
  }
});

test("a route of a stage to itself is a loop 16 px out at its right and 20 px high, in both widths", () => {
  for (const narrow of [undefined, PHONE]) {
    const drawing = layoutBlueprint(NESTED, { narrow });
    const spec = stageOf(drawing, "spec");
    const loop = lineOf(drawing, "work:spec>spec:other")?.points ?? [];
    const right = spec.x + spec.w;
    expect(loop.map((point) => point.x)).toEqual([
      right,
      right + 16,
      right + 16,
      right,
    ]);
    const [from, , , to] = loop;
    expect((from?.y ?? 0) - (to?.y ?? 0)).toBe(20);
    expect(to?.y).toBeGreaterThan(spec.y);
    expect(from?.y).toBeLessThan(spec.y + METRICS.cardH);
  }
});

test("each stage that routes lead back to has a lane of its own, and lines leave a card 7 px apart", () => {
  const drawing = layoutBlueprint(LANDING);
  const left = stageOf(drawing, "land").x;
  const lanes = new Map<string, number>();
  for (const { points, to } of drawing.lines) {
    const x = Math.min(...points.map((point) => point.x));
    if (x < left) lanes.set(to, x);
  }
  expect(lanes.size).toBeGreaterThan(3);
  expect(new Set(lanes.values()).size).toBe(lanes.size);
  const out = drawing.lines
    .filter(
      ({ id, points }) => id.startsWith("root:land>") && points[0]?.x === left,
    )
    .map(({ points }) => points[0]?.y ?? 0);
  expect(out).toHaveLength(2);
  expect(Math.abs((out[0] ?? 0) - (out[1] ?? 0))).toBe(7);
});

test("a detour joins the path 16 px below the top of the card, and its row has 22 and 24 px around it", () => {
  const drawing = layoutBlueprint(LANDING);
  const [implement, mended, review] = ["implement", "mended", "review"].map(
    (name) => stageOf(drawing, name),
  );
  if (!implement || !mended || !review) throw new Error("a stage is missing");
  expect(lineOf(drawing, "root:mended>review")?.points.at(-1)?.y).toBe(
    review.y + 16,
  );
  expect(mended.y - implement.y - implement.h).toBe(22);
  expect(review.y - mended.y - mended.h).toBe(24);
  expect(mended.x - implement.x - implement.w).toBe(48);
});

test("a stage that starts on its own stands under the end, with where it goes next", () => {
  const drawing = layoutBlueprint(LANDING);
  const end = nodeOf(drawing, "end:root");
  const [heading] = drawing.headings;
  const criteria = stageOf(drawing, "criteria");
  expect(heading?.y).toBeGreaterThan(end.y + end.h);
  expect(criteria.y).toBeGreaterThan(heading?.y ?? Infinity);
  expect(criteria.next?.lines).toEqual(["Implement"]);
  expect(stageOf(drawing, "broken").next?.lines).toEqual(["Implement"]);
});

test("every other route has a line that is drawn only when it is asked for", () => {
  const drawing = layoutBlueprint(LANDING);
  const rework = lineOf(drawing, "root:deliver>implement:other");
  expect(rework).toMatchObject({
    look: "other",
    dashed: false,
    routes: ["root:deliver:rework"],
  });
  const limit = lineOf(drawing, "root:implement>deliver:limit:other");
  expect(limit).toMatchObject({
    dashed: true,
    routes: ["root:implement:limit"],
  });
  // Ways back to one stage run in one lane.
  const lane = (id: string) =>
    Math.min(...(lineOf(drawing, id)?.points.map((p) => p.x) ?? []));
  expect(lane("root:review>implement:other")).toBe(
    lane("root:land>implement:other"),
  );
});

test("a stage whose gate picks the route is higher by the strip that says so", () => {
  const drawing = layoutBlueprint(LANDING);
  expect(stageOf(drawing, "ship").h - stageOf(drawing, "land").h).toBe(
    METRICS.strip,
  );
  // The gate of `implement` asks only when needed: nothing on its card.
  expect(stageOf(drawing, "implement").h).toBe(METRICS.cardH);
});

test("in a narrow window a detour is set in under its stage", () => {
  const drawing = layoutBlueprint(LANDING, { narrow: PHONE });
  const implement = stageOf(drawing, "implement");
  const mended = stageOf(drawing, "mended");
  expect(mended.x).toBe(implement.x + METRICS.indent);
  expect(mended.x + mended.w).toBe(implement.x + implement.w);
  expect(mended.y).toBeGreaterThan(implement.y + implement.h);
});

test("in a phone's window every card has one row, and a detour a straight line from the path's", () => {
  // What the shell's rail leaves of 375.
  const drawing = layoutBlueprint(LANDING, { narrow: 318 });
  expect(drawing.width).toBeLessThanOrEqual(318);
  const stages = drawing.nodes.filter((node) => node.kind === "stage");
  expect(stages).toHaveLength(LANDING.stages.length);
  for (const { stage, name, next, marksUnder } of stages)
    expect([stage, name.length, next?.beside ?? true, marksUnder]).toEqual([
      stage,
      1,
      true,
      false,
    ]);
  const { x, w } = nodeOf(drawing, "start:root");
  const rail = x + METRICS.rail;
  expect(w).toBeGreaterThan(METRICS.rail);
  const tees = drawing.lines.filter(
    ({ id, look }) => look === "detour" && !id.endsWith(":other"),
  );
  expect(tees).toHaveLength(4);
  for (const { points } of tees) {
    expect(points).toHaveLength(2);
    expect(points[0]?.x).toBe(rail);
    expect(points[0]?.y).toBe(points[1]?.y);
  }
});

test("where the path ends in a closed group, the line to a detour comes down from its card", () => {
  const plan = madeUpBlueprint({ root: ["a"] }, [
    madeUpStage("a", [{ to: "x", when: "It holds." }, "b"], { group: "G" }),
    madeUpStage("b", [], { group: "G" }),
    madeUpStage("x", [], { group: "Other" }),
  ]);
  const drawing = layoutBlueprint(plan, {
    narrow: 318,
    closed: new Set(["group:a"]),
  });
  expect(problemsOf(drawing, plan)).toEqual([]);
  const group = nodeOf(drawing, "group:a");
  const line = drawing.lines.find((one) => one.routes.includes("root:a:0"));
  expect(line?.points).toHaveLength(3);
  expect(line?.points[0]?.y).toBe(group.y + group.h);
});

test("a scope is a box around its stages, and the path's line runs through it", () => {
  const drawing = layoutBlueprint(NESTED);
  const work = stageOf(drawing, "work");
  expect(work).toMatchObject({ kind: "scope", open: true });
  const held = drawing.nodes.filter((node) => node.scope === "work");
  expect(held.map((node) => node.stage)).toEqual([
    "triage",
    "spec",
    "implement",
    "security-check",
    "review",
  ]);
  expect(stageOf(drawing, "triage").x).toBe(stageOf(drawing, "research").x);
  // 12 px from its cards to the frame, and the lanes of its routes outside of it.
  const [triage, review] = [
    stageOf(drawing, "triage"),
    stageOf(drawing, "review"),
  ];
  expect(triage.x - work.x).toBe(12);
  expect(work.x + work.w - triage.x - triage.w).toBe(12);
  expect(work.y + work.h - review.y - review.h).toBe(12);
  // One line from the stage before the box to the first in it: it takes the route of both.
  expect(lineOf(drawing, "root:research>work")?.routes).toEqual([
    "root:research:0",
    "work:start:0",
  ]);
});

test("the lanes of the routes inside a scope run clear of its frame, in both widths", () => {
  for (const [narrow, off] of [
    [undefined, METRICS.firstLane],
    [PHONE, METRICS.firstCloseLane],
  ] as const) {
    const drawing = layoutBlueprint(NESTED, { narrow });
    const work = stageOf(drawing, "work");
    const back = lineOf(drawing, "work:review>implement:other");
    expect(back?.points[1]?.x).toBe(work.x - off);
    // Those of the blueprint itself are further out.
    const outer = lineOf(drawing, "root:ship>work:other");
    expect(outer?.points[1]?.x).toBeLessThan(work.x - off);
  }
});

test("a closed scope that starts on its own says where it goes next, as a stage does", () => {
  const plan = madeUpBlueprint({ root: ["a"], alone: ["in"] }, [
    madeUpStage("a", ["end"]),
    madeUpStage("alone", ["a"], { kind: "scope", prompt: "" }),
    madeUpStage("in", ["end"], { scope: "alone" }),
  ]);
  for (const narrow of [undefined, 240]) {
    const drawing = layoutBlueprint(plan, {
      narrow,
      closed: new Set(["alone"]),
    });
    expect(problemsOf(drawing, plan)).toEqual([]);
    const { next, h, block } = stageOf(drawing, "alone");
    expect(next?.lines).toEqual(["A"]);
    // Under the name and the number of stages it has a line of its own.
    expect(next?.beside).toBe(block?.beside);
    expect(h).toBe(
      METRICS.closedH + (next?.beside === true ? 0 : METRICS.line),
    );
  }
});

test("on a small card the name of a closed scope is not broken: its marks go under it", () => {
  const plan = madeUpBlueprint({ root: ["a"], implement: ["in"] }, [
    madeUpStage("a", [{ to: "implement", when: "It holds." }, "end"]),
    madeUpStage("implement", [{ to: "a", when: "Again." }, "end"], {
      kind: "scope",
      prompt: "",
    }),
    madeUpStage("in", ["end"], {
      scope: "implement",
      gates: [madeUpGate("in", { answers: ["go", "stop"], picksRoute: true })],
    }),
  ]);
  const drawing = layoutBlueprint(plan, { closed: new Set(["implement"]) });
  expect(problemsOf(drawing, plan)).toEqual([]);
  expect(stageOf(drawing, "implement")).toMatchObject({
    name: ["Implement"],
    small: true,
    marksUnder: true,
    h: METRICS.closedH + METRICS.line,
  });
});

test("a closed scope is a card, and what follows moves up", () => {
  const drawing = layoutBlueprint(NESTED, { closed: new Set(["work"]) });
  expect(problemsOf(drawing, NESTED)).toEqual([]);
  expect(stageOf(drawing, "work")).toMatchObject({
    open: false,
    h: METRICS.closedH,
    // A person decides at `spec`.
    block: { stages: 5, decides: true, beside: true },
  });
  expect(drawing.nodes.filter((node) => node.scope === "work")).toEqual([]);
});

test("a name that does not fit is in several lines, and the card is higher", () => {
  const plan = madeUpBlueprint({ root: ["long"] }, [
    madeUpStage("long", ["end"], {
      displayName: "Check what the change does to the measures of every page",
    }),
  ]);
  const card = stageOf(layoutBlueprint(plan), "long");
  expect(card.name.join(" ")).toBe(plan.stages[0]?.displayName);
  expect(card.h).toBe(METRICS.cardH + (card.name.length - 1) * METRICS.line);
});

test("what the factory's files get wrong is left out, and the rest is drawn", () => {
  const plan = madeUpBlueprint({ root: ["a", "nowhere"] }, [
    madeUpStage("a", ["gone", "end"]),
    madeUpStage("alone", []),
  ]);
  const drawing = layoutBlueprint(plan);
  expect(problemsOf(drawing, plan)).toEqual([]);
  expect(drawing.lines.map((line) => line.id)).toEqual([
    "root:start>a",
    "root:a>end",
  ]);
  expect(stageOf(drawing, "alone").next).toBeUndefined();
});

test("a blueprint with no stage is its start alone", () => {
  const drawing = layoutBlueprint({ scopes: [], stages: [] });
  expect(drawing.nodes.map((node) => node.id)).toEqual(["start:root"]);
  expect(drawing.lines).toEqual([]);
});
