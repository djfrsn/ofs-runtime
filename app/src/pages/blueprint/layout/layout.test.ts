import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  madeUpBlueprint,
  madeUpGate,
  madeUpStage,
  NESTED,
  THREE,
  TWENTY,
} from "./blueprints.ts";
import { problemsOf } from "./check.ts";
import { METRICS } from "./geometry.ts";
import { gateId, layoutBlueprint, stageId, transitionId } from "./layout.ts";

const CASES = [
  ["three stages", THREE],
  ["a nested scope with a loop", NESTED],
  ["twenty stages", TWENTY],
] as const;

test.each(CASES)(
  "%s: nothing is wrong with the drawing",
  (_name, blueprint) => {
    expect(problemsOf(layoutBlueprint(blueprint), blueprint)).toEqual([]);
  },
);

test.each(CASES)(
  "%s: the same blueprint gives the same drawing",
  (_name, blueprint) => {
    const first = layoutBlueprint(blueprint);
    const again = layoutBlueprint(structuredClone(blueprint));
    expect(again).toEqual(first);
    expect(JSON.stringify(again)).toBe(JSON.stringify(first));
  },
);

test("a node is as high as the token says", () => {
  const css = readFileSync("src/styles/tokens/component.css", "utf8");
  expect(css).toContain(`--ofs-size-node: ${METRICS.nodeH}px;`);
});

test("stages in a line stand in one column, top down, at the design's size", () => {
  const { nodes, edges, width } = layoutBlueprint(THREE);
  expect(nodes.map((n) => n.label)).toEqual([
    "Start",
    "plan",
    "build",
    "check",
    "End",
  ]);
  expect(new Set(nodes.map((n) => n.x)).size).toBe(1);
  expect(nodes.every((n) => n.w === 264 && n.h === 34)).toBe(true);
  const tops = nodes.map((n) => n.y);
  expect(tops).toEqual(tops.toSorted((a, b) => a - b));
  expect(new Set(tops.slice(1).map((y, i) => y - (tops[i] ?? 0)))).toEqual(
    new Set([METRICS.nodeH + METRICS.rowSpace]),
  );
  expect(width).toBe(264 + 2 * METRICS.around);
  // Each transition is one straight line down.
  expect(edges.every((e) => e.points.length === 2 && !e.back)).toBe(true);
});

test("a scope is a card around its stages, and a gate a box after its stage", () => {
  const { nodes, edges } = layoutBlueprint(NESTED);
  const by = (id: string) => {
    const node = nodes.find((n) => n.id === id);
    if (node === undefined) throw new Error(`no ${id}`);
    return node;
  };
  const work = by(stageId("work"));
  expect(work.kind).toBe("scope");
  expect(nodes.filter((n) => n.scope === "work" && !n.port)).toHaveLength(6);
  // The card is drawn before what it holds.
  expect(nodes.indexOf(work)).toBeLessThan(
    nodes.indexOf(by(stageId("triage"))),
  );
  const gate = by(gateId("triage", "scoping"));
  expect(gate.y).toBeGreaterThan(by(stageId("triage")).y);
  expect(gate.y).toBeLessThan(by(stageId("spec")).y);
  // The stage's transition leaves from its gate.
  const onward = edges.find((e) => e.id === transitionId("work", "triage", 0));
  expect(onward).toMatchObject({ from: gate.id, to: stageId("spec") });
  // In a nested scope the start and the end are places on the card's edge.
  const entry = by("start:work");
  expect(entry).toMatchObject({ port: true, w: 0, y: work.y });
  expect(entry.x).toBe(work.x + work.w / 2);
  expect(by("end:work").y).toBe(work.y + work.h);
});

test("a loop runs at the right of its scope, and a skip at the left", () => {
  const { nodes, edges } = layoutBlueprint(NESTED);
  const right = (scope: string) =>
    Math.max(...nodes.filter((n) => n.scope === scope).map((n) => n.x + n.w));
  const left = Math.min(
    ...nodes.filter((n) => n.scope === "root").map((n) => n.x),
  );
  const loop = edges.find((e) => e.id === transitionId("work", "review", 0));
  expect(loop?.back).toBe(true);
  expect(Math.max(...(loop?.points ?? []).map((p) => p.x))).toBe(
    right("work") + METRICS.gutter,
  );
  const skip = edges.find((e) => e.id === transitionId("root", "research", 1));
  expect(skip?.back).toBe(false);
  expect(Math.min(...(skip?.points ?? []).map((p) => p.x))).toBe(
    left - METRICS.gutter,
  );
});

test("every line beside a scope has a lane of its own", () => {
  const { edges } = layoutBlueprint(TWENTY);
  const lanes = edges
    .filter((e) => e.scope === "build" && e.points.length >= 4)
    .map((e) => Math.max(...e.points.map((p) => p.x)));
  expect(new Set(lanes).size).toBe(lanes.length);
});

test("a stage that leads to itself has a small loop at its side", () => {
  const { edges, nodes } = layoutBlueprint(TWENTY);
  const monitor = nodes.find((n) => n.id === stageId("monitor"));
  const self = edges.find((e) => e.id === transitionId("root", "monitor", 0));
  expect(self?.from).toBe(self?.to);
  expect(self?.points[0]?.x).toBe((monitor?.x ?? 0) + (monitor?.w ?? 0));
});

test("twenty stages stay as wide as a window shows at 100%", () => {
  const { width, nodes } = layoutBlueprint(TWENTY);
  expect(
    nodes.filter((n) => n.kind === "stage" || n.kind === "scope"),
  ).toHaveLength(20);
  expect(width).toBeLessThan(1332 - 272);
});

test("what the factory's files get wrong is left out, and the rest is drawn", () => {
  const blueprint = madeUpBlueprint({ root: ["a", "nowhere"] }, [
    madeUpStage("a", ["gone", "end"], {
      gates: [madeUpGate("first"), madeUpGate("second")],
    }),
    madeUpStage("alone", []),
  ]);
  const drawing = layoutBlueprint(blueprint);
  expect(problemsOf(drawing, blueprint)).toEqual([]);
  expect(drawing.edges.map((e) => e.id)).toEqual([
    "link:gate:a/first",
    "link:gate:a/second",
    "root:start:0",
    "root:a:1",
  ]);
  // A stage nothing leads to is drawn all the same.
  expect(drawing.nodes.some((n) => n.id === stageId("alone"))).toBe(true);
});

test("a blueprint with no stage is its start alone", () => {
  const drawing = layoutBlueprint({ scopes: [], stages: [] });
  expect(drawing.nodes.map((n) => n.id)).toEqual(["start:root"]);
  expect(drawing.edges).toEqual([]);
});
