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
import { gateWidth, METRICS } from "./geometry.ts";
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
  // One column: every box has the same middle.
  expect(new Set(nodes.map((n) => n.x + n.w / 2)).size).toBe(1);
  // The blueprint's own Start has a second line; a stage is 232 by 36; the End is narrower.
  expect(nodes.map((n) => [n.w, n.h])).toEqual([
    [264, 52],
    [232, 36],
    [232, 36],
    [232, 36],
    [168, 36],
  ]);
  const tops = nodes.map((n) => n.y);
  expect(tops).toEqual(tops.toSorted((a, b) => a - b));
  const gaps = nodes.slice(1).map((n, i) => {
    const above = nodes[i];
    return above === undefined ? 0 : n.y - above.y - above.h;
  });
  expect(new Set(gaps)).toEqual(new Set([METRICS.rowSpace]));
  expect(width).toBe(264 + 2 * METRICS.around);
  // Each transition is one straight line down.
  expect(edges.every((e) => e.points.length === 2 && !e.back)).toBe(true);
});

test("a scope is a card around its stages, and a gate a pill after its stage", () => {
  const { nodes, edges } = layoutBlueprint(NESTED);
  const by = (id: string) => {
    const node = nodes.find((n) => n.id === id);
    if (node === undefined) throw new Error(`no ${id}`);
    return node;
  };
  const work = by(stageId("work"));
  expect(work.kind).toBe("scope");
  expect(nodes.filter((n) => n.scope === "work")).toHaveLength(8);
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
  // A gate is lower than a stage, and as wide as its name asks.
  expect(gate).toMatchObject({ h: 28, w: gateWidth("scoping") });
  expect(gateWidth("ship")).toBe(168);
  expect(gateWidth("spec-review")).toBe(213);
  // In a nested scope the start and the end are boxes, narrower than a stage, at the middle of
  // the card; its name has room above the start, and who orchestrates it under the end.
  const entry = by("start:work");
  expect(entry).toMatchObject({ port: false, w: 168, h: 36 });
  expect(entry.x + entry.w / 2).toBe(work.x + work.w / 2);
  expect(entry.y - work.y).toBe(METRICS.portRise);
  const exit = by("end:work");
  expect(work.y + work.h - (exit.y + exit.h)).toBe(METRICS.scopeFoot);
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
