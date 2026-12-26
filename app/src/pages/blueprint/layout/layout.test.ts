import { expect, test } from "vitest";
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
import type { Drawing } from "./geometry.ts";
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

/** A number from 0 up to 1, the same row of them for a seed. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** A blueprint nobody would write: any stage leads anywhere, scopes hold scopes. */
function anyBlueprint(seed: number) {
  const next = numbers(seed);
  const pick = (most: number) => Math.floor(next() * most);
  const names = ["root", "in-1", "in-2"];
  const scopes = names.slice(0, 1 + pick(3));
  const stages = scopes.flatMap((scope, depth) => {
    const own = Array.from(
      { length: 2 + pick(6) },
      (_, at) => `${scope}-${at}`,
    );
    const inner = scopes[depth + 1];
    if (inner !== undefined) own.splice(pick(own.length), 0, inner);
    const anywhere = () => own[pick(own.length + 1)] ?? "end";
    return own.map((name) =>
      madeUpStage(
        name,
        Array.from({ length: pick(4) }, () => ({
          to: anywhere(),
          when: "It holds.",
        })),
        {
          scope,
          kind: name === inner ? "scope" : "leaf",
          displayName:
            pick(4) === 0 ? "A name that takes more room than a card" : name,
          gates:
            pick(4) === 0 ? [madeUpGate("asks", { picksRoute: true })] : [],
          otherRoutes:
            pick(4) === 0
              ? [{ by: "limit", to: anywhere(), when: "At the limit." }]
              : [],
        },
      ),
    );
  });
  const starts = scopes.map((scope) => {
    const own = stages.filter((stage) => stage.scope === scope);
    const to = Array.from(
      { length: 1 + pick(2) },
      () => own[pick(own.length)]?.name ?? "end",
    );
    return [scope, to] as const;
  });
  return madeUpBlueprint(Object.fromEntries(starts), stages);
}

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
    "root:land>mend",
    "root:land>merge",
    "root:mended>review",
    "root:walkthrough>deliver",
    "root:mend>end",
    "root:merge>end",
  ]);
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
  // One line from the stage before the box to the first in it: it takes the route of both.
  expect(lineOf(drawing, "root:research>work")?.routes).toEqual([
    "root:research:0",
    "work:start:0",
  ]);
});

test("a closed scope is a card, and what follows moves up", () => {
  const drawing = layoutBlueprint(NESTED, { closed: new Set(["work"]) });
  expect(problemsOf(drawing, NESTED)).toEqual([]);
  expect(stageOf(drawing, "work")).toMatchObject({
    open: false,
    h: METRICS.closedH,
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
