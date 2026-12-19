/**
 * The factory map's layout as a pure function: the same blueprint always gives the same numbers,
 * no two boxes and no two condition labels land on each other, loops come out as back edges, and
 * a blueprint with forty stages, nested scopes and loops still lays out.
 */
import { describe, expect, it } from "vitest";
import type {
  MapBlueprintView,
  MapEdgeView,
  MapScopeView,
  MapStageView,
} from "../../src/ui/server/api-types.js";
import {
  clip,
  layoutBlueprint,
  METRICS,
  readingOrder,
  type LayoutNode,
  type Rect,
} from "../../src/ui/web/map-layout.js";
import { itemAt } from "./helpers.js";

function stage(
  name: string,
  options: Partial<MapStageView> = {},
): MapStageView {
  return {
    name,
    scope: "root",
    kind: "leaf",
    worker: "worker",
    adapter: "claude-code",
    model: "test-model",
    session: "inline",
    conversation: "worker",
    maxVisits: 5,
    maxAttempts: 3,
    gates: [],
    checks: [],
    to: [{ to: "end" }],
    prompt: "Do the work.",
    ...options,
  };
}

function scope(
  name: string,
  stages: string[],
  start: MapEdgeView[],
  depth = 0,
): MapScopeView {
  return { name, worker: "worker", start, stages, depth };
}

/** A small blueprint: a loop back from `check` to `build`, and a conditional fan-out from start. */
function small(): MapBlueprintView {
  return {
    scopes: [
      scope(
        "root",
        ["plan", "build", "check", "report"],
        [{ to: "plan", when: "The request needs a change." }, { to: "report" }],
      ),
    ],
    stages: [
      stage("plan", { to: [{ to: "build" }] }),
      stage("build", { to: [{ to: "check" }] }),
      stage("check", {
        to: [
          { to: "build", when: "The check failed and the work goes back." },
          { to: "report", when: "Every check passed." },
        ],
      }),
      stage("report", { to: [{ to: "end" }] }),
    ],
  };
}

/** The one edge from `step-<n>` to the step after it. */
const toNextStep = (n: number): MapEdgeView[] => [{ to: `step-${n + 1}` }];

/**
 * Forty leaf stages in five scopes (one of them two deep), with four scope stages on top: a chain
 * of sixteen steps at the root, a self-loop, three loops back to an earlier stage, a loop from the
 * last step back to the first, and transitions that skip layers.
 */
function large(): MapBlueprintView {
  const scopes: MapScopeView[] = [];
  const stages: MapStageView[] = [];
  const step = (n: number, to: MapEdgeView[]): void =>
    void stages.push(stage(`step-${n}`, { to }));

  for (let i = 0; i < 16; i += 1) {
    if (i === 3)
      step(i, [
        { to: "batch-0", when: "The request needs a build." },
        { to: "step-4", when: "The request is text only." },
      ]);
    else if (i === 6)
      step(i, [
        {
          to: "step-2",
          when: "A reviewer sent the work back to the second step.",
        },
        { to: "step-7", when: "The review passed." },
      ]);
    else if (i === 8)
      step(i, [
        { to: "step-8", when: "More batches are left in this step." },
        { to: "step-9", when: "No batch is left." },
      ]);
    else if (i === 9)
      step(i, [
        { to: "batch-2", when: "The step produced artefacts." },
        { to: "step-10", when: "The step produced nothing to package." },
      ]);
    else if (i === 12)
      step(i, [
        { to: "batch-3", when: "The release has to be signed." },
        { to: "step-13", when: "The release needs no signature." },
      ]);
    else if (i === 14)
      step(i, [
        {
          to: "step-0",
          when: "The whole run starts again from the first step.",
        },
        { to: "step-15", when: "The run is done." },
      ]);
    else if (i === 15) step(i, [{ to: "end" }]);
    else step(i, toNextStep(i));
  }
  const rootStages = [
    "step-0",
    "step-1",
    "step-2",
    "step-3",
    "step-4",
    "step-5",
    "batch-0",
    "step-6",
    "step-7",
    "step-8",
    "step-9",
    "step-10",
    "step-11",
    "batch-2",
    "step-12",
    "step-13",
    "step-14",
    "step-15",
    "batch-3",
  ];
  scopes.push(scope("root", rootStages, [{ to: "step-0" }]));

  const batch = (
    name: string,
    holder: string,
    depth: number,
    inner: string[],
    to: MapEdgeView[],
  ): void => {
    scopes.push(scope(name, inner, [{ to: itemAt(inner, 0) }], depth));
    stages.push(
      stage(name, {
        scope: holder,
        kind: "scope",
        worker: `builder-${depth}`,
        to,
        prompt: "",
      }),
    );
  };
  const chain = (
    prefix: string,
    scopeName: string,
    count: number,
    last: MapEdgeView[],
  ): string[] => {
    const names: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const id = `${prefix}-${i}`;
      names.push(id);
      stages.push(
        stage(id, {
          scope: scopeName,
          worker: `${prefix}-worker`,
          to: i === count - 1 ? last : [{ to: `${prefix}-${i + 1}` }],
        }),
      );
    }
    return names;
  };

  const b0 = chain("b0", "batch-0", 6, [
    { to: "b0-1", when: "Something is left over." },
    { to: "end", when: "The batch is done." },
  ]);
  // `batch-1` sits inside `batch-0`: a scope two deep.
  b0.splice(3, 0, "batch-1");
  stages.find((s) => s.name === "b0-2")!.to = [
    { to: "batch-1", when: "The batch has sub-batches." },
    { to: "b0-3", when: "The batch is flat." },
  ];
  batch("batch-0", "root", 1, b0, [{ to: "step-6" }]);
  batch(
    "batch-1",
    "batch-0",
    2,
    chain("b1", "batch-1", 6, [
      { to: "b1-2", when: "A sub-batch failed." },
      { to: "end", when: "Every sub-batch passed." },
    ]),
    [{ to: "b0-3" }],
  );
  batch(
    "batch-2",
    "root",
    1,
    chain("b2", "batch-2", 6, [
      { to: "b2-0", when: "The package did not build." },
      { to: "end", when: "The package built." },
    ]),
    [{ to: "step-10" }],
  );
  batch("batch-3", "root", 1, chain("b3", "batch-3", 6, [{ to: "end" }]), [
    { to: "step-13" },
  ]);
  return { scopes, stages };
}

function rects(nodes: readonly LayoutNode[]): Map<string, LayoutNode> {
  return new Map(nodes.map((n) => [n.id, n]));
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/** True when `a` is the box of a scope that (directly or not) holds `b`. */
function holds(
  byId: Map<string, LayoutNode>,
  a: LayoutNode,
  b: LayoutNode,
): boolean {
  let parent = b.parent;
  for (let depth = 0; parent !== undefined && depth < 20; depth += 1) {
    if (parent === a.id) return true;
    parent = byId.get(parent)?.parent;
  }
  return false;
}

describe("layoutBlueprint", () => {
  it("is the same on every call for the same blueprint", () => {
    const once = layoutBlueprint(large());
    const twice = layoutBlueprint(large());
    expect(JSON.stringify(twice)).toBe(JSON.stringify(once));
    // And nothing of the input leaks into the next call.
    expect(JSON.stringify(layoutBlueprint(large()))).toBe(JSON.stringify(once));
  });

  it("draws every stage of every scope, with start and end", () => {
    const blueprint = large();
    const layout = layoutBlueprint(blueprint);
    const ids = new Set(layout.nodes.map((n) => n.id));
    expect(blueprint.stages.filter((s) => s.kind === "leaf")).toHaveLength(40);
    expect(blueprint.stages).toHaveLength(44); // 40 leaves plus the four scope stages
    for (const s of blueprint.stages) expect(ids, s.name).toContain(s.name);
    expect(ids).toContain("start:root");
    expect(ids).toContain("end:root");
    expect(ids).toContain("start:batch-0");
    expect(ids).toContain("start:batch-1");
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
    for (const n of layout.nodes) {
      expect(Number.isFinite(n.x) && Number.isFinite(n.y), n.id).toBe(true);
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.x + n.w).toBeLessThanOrEqual(layout.width);
      expect(n.y + n.h).toBeLessThanOrEqual(layout.height);
    }
  });

  it("never puts two boxes on each other, except a scope and what it holds", () => {
    for (const blueprint of [small(), large()]) {
      const layout = layoutBlueprint(blueprint);
      const byId = rects(layout.nodes);
      for (let i = 0; i < layout.nodes.length; i += 1) {
        for (let j = i + 1; j < layout.nodes.length; j += 1) {
          const a = itemAt(layout.nodes, i);
          const b = itemAt(layout.nodes, j);
          if (holds(byId, a, b) || holds(byId, b, a)) continue;
          expect(overlaps(a, b), `${a.id} and ${b.id} overlap`).toBe(false);
        }
      }
    }
  });

  it("keeps every box of a scope inside the scope box", () => {
    const layout = layoutBlueprint(large());
    const byId = rects(layout.nodes);
    for (const node of layout.nodes) {
      if (node.parent === undefined) continue;
      const box = byId.get(node.parent);
      expect(box, node.parent).toBeTruthy();
      if (!box) continue;
      expect(node.x, node.id).toBeGreaterThanOrEqual(box.x);
      expect(node.y, node.id).toBeGreaterThanOrEqual(
        box.y + METRICS.scopeHeadH,
      );
      expect(node.x + node.w, node.id).toBeLessThanOrEqual(box.x + box.w);
      expect(node.y + node.h, node.id).toBeLessThanOrEqual(box.y + box.h);
    }
  });

  it("never puts two condition labels on each other", () => {
    for (const [blueprint, least] of [
      [small(), 3],
      [large(), 14],
    ] as const) {
      const labels = layoutBlueprint(blueprint)
        .edges.map((e) => e.label)
        .filter((l): l is NonNullable<typeof l> => l !== undefined);
      expect(labels.length).toBeGreaterThanOrEqual(least);
      for (let i = 0; i < labels.length; i += 1) {
        for (let j = i + 1; j < labels.length; j += 1) {
          const a = itemAt(labels, i);
          const b = itemAt(labels, j);
          expect(overlaps(a, b), `"${a.text}" and "${b.text}" overlap`).toBe(
            false,
          );
        }
      }
    }
  });

  it("marks a transition back to an earlier stage as a back edge, and nothing else", () => {
    const layout = layoutBlueprint(small());
    const back = layout.edges.filter((e) => e.back);
    expect(back.map((e) => `${e.from}->${e.to}`)).toEqual(["check->build"]);
    for (const edge of layout.edges)
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
    // The loop is drawn down the left of the stages it goes around.
    const left = Math.min(...layout.nodes.map((n) => n.x));
    expect(Math.min(...(back[0]?.points ?? []).map((p) => p.x))).toBeLessThan(
      left,
    );
  });
});

describe("layoutBlueprint", () => {
  it("finds the loops of a large blueprint, including a stage that goes back to itself", () => {
    const layout = layoutBlueprint(large());
    const back = layout.edges
      .filter((e) => e.back)
      .map((e) => `${e.from}->${e.to}`);
    expect(back).toContain("step-6->step-2");
    expect(back).toContain("step-8->step-8");
    expect(back).toContain("step-14->step-0");
    expect(back).toContain("b0-5->b0-1");
    expect(back).toContain("b1-5->b1-2");
    // Everything that is not a loop goes forward: its target sits in a later layer.
    const byId = rects(layout.nodes);
    for (const edge of layout.edges) {
      if (edge.back) continue;
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      expect(to?.layer, `${edge.from}->${edge.to}`).toBeGreaterThan(
        from?.layer ?? 0,
      );
    }
  });

  it("puts start in the first layer and end in the last of its scope", () => {
    const layout = layoutBlueprint(large());
    const byId = rects(layout.nodes);
    expect(byId.get("start:root")?.layer).toBe(0);
    const root = layout.nodes.filter((n) => n.scope === "root");
    const end = byId.get("end:root");
    expect(end).toBeTruthy();
    for (const n of root)
      if (n.id !== "end:root")
        expect(n.layer, n.id).toBeLessThan(end?.layer ?? 0);
  });

  it("lays out a blueprint with no stage at all without failing", () => {
    const layout = layoutBlueprint({
      scopes: [scope("root", [], [])],
      stages: [],
    });
    expect(layout.nodes.map((n) => n.id)).toEqual(["start:root"]);
    expect(layout.width).toBeGreaterThan(0);
  });

  it("keeps a forty-stage blueprint a drawing a person can read: a column of layers, not a field of boxes", () => {
    const layout = layoutBlueprint(large());
    // The root is a chain, so the drawing is tall and narrow: it scrolls down, and "fit" shrinks it to the width.
    expect(layout.width).toBeLessThan(2500);
    expect(layout.height).toBeGreaterThan(layout.width);
    // The drawing is no larger than the boxes and the bands between the layers need.
    const area = layout.nodes
      .filter((n) => n.kind !== "scope")
      .reduce((sum, n) => sum + n.w * n.h, 0);
    expect(area).toBeGreaterThan(0);
    expect(layout.width * layout.height).toBeLessThan(area * 30);
  });
});

describe("clip and readingOrder", () => {
  it("shortens a long condition and leaves a short one alone", () => {
    expect(clip("short", 20)).toBe("short");
    expect(clip("a".repeat(60), 10)).toBe(`${"a".repeat(9)}…`);
    expect(clip("two   lines\nhere", 40)).toBe("two lines here");
  });

  it("lists every stage once, a scope followed by what it holds", () => {
    const blueprint = large();
    const order = readingOrder(blueprint).map((e) => e.stage.name);
    expect(new Set(order).size).toBe(order.length);
    expect(order).toHaveLength(blueprint.stages.length);
    expect(order.indexOf("batch-0")).toBeLessThan(order.indexOf("b0-0"));
    expect(order.indexOf("batch-1")).toBeLessThan(order.indexOf("b1-0"));
    expect(order.indexOf("b1-0")).toBeLessThan(order.indexOf("b0-3"));
    expect(order.indexOf("b0-5")).toBeLessThan(order.indexOf("step-6"));
  });
});
