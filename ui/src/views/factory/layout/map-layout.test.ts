// @vitest-environment node
/**
 * The factory map's layout as a pure function: exact geometry for small graphs (one stage, a
 * loop, a self-loop in a nested scope), the same numbers on every call, no two boxes and no two
 * condition labels on each other, and a blueprint with forty stages that still lays out.
 */
import { describe, expect, test } from "vitest";
import { clip, type LayoutNode, METRICS, overlaps } from "./geometry.ts";
import { layoutBlueprint, readingOrder } from "./map-layout.ts";
import { large, nested, scope, single, small } from "./test-blueprints.ts";

function byId(nodes: readonly LayoutNode[]): Map<string, LayoutNode> {
  return new Map(nodes.map((n) => [n.id, n]));
}

/** True when `a` is the box of a scope that (directly or not) holds `b`. */
function holds(
  nodes: Map<string, LayoutNode>,
  a: LayoutNode,
  b: LayoutNode,
): boolean {
  let parent = b.parent;
  for (let depth = 0; parent !== undefined && depth < 20; depth += 1) {
    if (parent === a.id) return true;
    parent = nodes.get(parent)?.parent;
  }
  return false;
}

function boxes(blueprintName: "single" | "small" | "nested"): string[] {
  const blueprint = { single, small, nested }[blueprintName]();
  return layoutBlueprint(blueprint).nodes.map(
    (n) => `${n.id} ${n.x},${n.y} ${n.w}x${n.h} layer ${n.layer}`,
  );
}

describe("exact geometry of small blueprints", () => {
  test("one stage: start, the stage and end in one column", () => {
    const layout = layoutBlueprint(single());
    expect([layout.width, layout.height]).toEqual([223.6, 312]);
    expect(boxes("single")).toEqual([
      "start:root 68.8,28 86x34 layer 0",
      "only 28,124 167.6x64 layer 1",
      "end:root 68.8,250 86x34 layer 2",
    ]);
    expect(layout.edges.map((e) => [e.from, e.to, e.back])).toEqual([
      ["start:root", "only", false],
      ["only", "end:root", false],
    ]);
    expect(layout.edges[0]?.points).toEqual([
      { x: 111.8, y: 62 },
      { x: 111.8, y: 93 },
      { x: 111.8, y: 93 },
      { x: 111.8, y: 124 },
    ]);
  });

  test("a loop goes up the left lane, a skipping edge down the right one", () => {
    const layout = layoutBlueprint(small());
    expect([layout.width, layout.height]).toEqual([515.6, 690]);
    expect(boxes("small")).toEqual([
      "start:root 336.8,28 86x34 layer 0",
      "plan 296,124 167.6x64 layer 1",
      "build 296,250 167.6x64 layer 2",
      "check 296,376 167.6x64 layer 3",
      "report 296,502 167.6x64 layer 4",
      "end:root 336.8,628 86x34 layer 5",
    ]);
    const loop = layout.edges.find((e) => e.back);
    expect(loop?.points).toEqual([
      { x: 320, y: 376 },
      { x: 320, y: 363 },
      { x: 272, y: 363 },
      { x: 272, y: 237 },
      { x: 320, y: 237 },
      { x: 320, y: 250 },
    ]);
    expect(loop?.label).toEqual({
      text: "The check failed and the work goes back.",
      x: 28,
      y: 291,
      w: 238,
      h: 18,
    });
    const skip = layout.edges.find(
      (e) => e.from === "start:root" && e.to === "report",
    );
    expect(skip?.points.map((p) => p.x)).toEqual([
      379.8, 379.8, 487.6, 487.6, 379.8, 379.8,
    ]);
    expect(skip?.label).toBeUndefined();
  });

  test("a scope stage holds its scope, and a stage that loops on itself", () => {
    const layout = layoutBlueprint(nested());
    expect(boxes("nested")).toEqual([
      "start:root 166,28 86x34 layer 0",
      "build 28,124 362x316 layer 1",
      "ship 125.2,502 167.6x64 layer 2",
      "end:root 166,628 86x34 layer 3",
      "start:build 241.2,162 86x34 layer 0",
      "compile 200.4,258 167.6x64 layer 1",
      "end:build 241.2,384 86x34 layer 2",
    ]);
    const self = layout.edges.find((e) => e.from === "compile" && e.back);
    expect(self?.to).toBe("compile");
    expect(self?.points).toEqual([
      { x: 200.4, y: 281 },
      { x: 176.4, y: 281 },
      { x: 176.4, y: 299 },
      { x: 200.4, y: 299 },
    ]);
    const ship = byId(layout.nodes).get("ship");
    expect(ship?.lines).toEqual([
      "worker",
      "claude-code · test-model",
      "inline · max 2 visits",
    ]);
    expect(byId(layout.nodes).get("compile")?.parent).toBe("build");
  });

  test("a review stage's box says the reviewer is chosen per task", () => {
    const blueprint = single();
    const only = blueprint.stages[0];
    if (only === undefined) throw new Error("no stage");
    blueprint.stages[0] = {
      ...only,
      conversation: "fresh",
      checks: [{ name: "c", run: "true", timeoutSeconds: 1 }],
      gates: [
        {
          name: "g",
          opens: "always",
          prompt: "?",
          outputs: "",
        },
        {
          name: "h",
          opens: "always",
          prompt: "?",
          outputs: "",
        },
      ],
      reviewers: { candidates: [] },
    };
    const node = byId(layoutBlueprint(blueprint).nodes).get("only");
    expect(node?.lines).toEqual([
      "worker",
      "reviewer chosen per task",
      "inline · fresh session · 1 check · 2 gates",
    ]);
  });
});

describe("layoutBlueprint", () => {
  test("is the same on every call for the same blueprint", () => {
    const once = JSON.stringify(layoutBlueprint(large()));
    expect(JSON.stringify(layoutBlueprint(large()))).toBe(once);
    expect(JSON.stringify(layoutBlueprint(large()))).toBe(once);
  });

  test("draws every stage of every scope, with start and end, inside the drawing", () => {
    const blueprint = large();
    const layout = layoutBlueprint(blueprint);
    const ids = new Set(layout.nodes.map((n) => n.id));
    expect(blueprint.stages.filter((s) => s.kind === "leaf")).toHaveLength(40);
    expect(blueprint.stages).toHaveLength(44);
    for (const s of blueprint.stages) expect(ids, s.name).toContain(s.name);
    for (const id of [
      "start:root",
      "end:root",
      "start:batch-0",
      "start:batch-1",
    ])
      expect(ids).toContain(id);
    for (const n of layout.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.x + n.w).toBeLessThanOrEqual(layout.width);
      expect(n.y + n.h).toBeLessThanOrEqual(layout.height);
    }
  });

  test("never puts two boxes on each other, except a scope and what it holds", () => {
    for (const blueprint of [small(), nested(), large()]) {
      const layout = layoutBlueprint(blueprint);
      const nodes = byId(layout.nodes);
      layout.nodes.forEach((a, i) => {
        for (const b of layout.nodes.slice(i + 1)) {
          if (holds(nodes, a, b) || holds(nodes, b, a)) continue;
          expect(overlaps(a, b), `${a.id} and ${b.id} overlap`).toBe(false);
        }
      });
    }
  });

  test("keeps every box of a scope inside the scope box, under its heading", () => {
    const layout = layoutBlueprint(large());
    const nodes = byId(layout.nodes);
    for (const node of layout.nodes) {
      if (node.parent === undefined) continue;
      const box = nodes.get(node.parent);
      expect(box, node.parent).toBeDefined();
      if (box === undefined) continue;
      expect(node.x).toBeGreaterThanOrEqual(box.x);
      expect(node.y).toBeGreaterThanOrEqual(box.y + METRICS.scopeHeadH);
      expect(node.x + node.w).toBeLessThanOrEqual(box.x + box.w);
      expect(node.y + node.h).toBeLessThanOrEqual(box.y + box.h);
    }
  });

  test("never puts two condition labels on each other", () => {
    for (const [blueprint, least] of [
      [small(), 3],
      [large(), 14],
    ] as const) {
      const labels = layoutBlueprint(blueprint).edges.flatMap((e) =>
        e.label === undefined ? [] : [e.label],
      );
      expect(labels.length).toBeGreaterThanOrEqual(least);
      labels.forEach((a, i) => {
        for (const b of labels.slice(i + 1))
          expect(overlaps(a, b), `"${a.text}" and "${b.text}"`).toBe(false);
      });
    }
  });

  test("finds the loops of a large blueprint; everything else goes forward", () => {
    const layout = layoutBlueprint(large());
    const back = layout.edges
      .filter((e) => e.back)
      .map((e) => `${e.from}->${e.to}`);
    for (const loop of [
      "step-6->step-2",
      "step-8->step-8",
      "step-14->step-0",
      "b0-5->b0-1",
      "b1-5->b1-2",
    ])
      expect(back).toContain(loop);
    const nodes = byId(layout.nodes);
    for (const edge of layout.edges) {
      if (edge.back) continue;
      expect(nodes.get(edge.to)?.layer).toBeGreaterThan(
        nodes.get(edge.from)?.layer ?? 0,
      );
    }
  });

  test("puts start in the first layer and end in the last of its scope", () => {
    const layout = layoutBlueprint(large());
    const nodes = byId(layout.nodes);
    expect(nodes.get("start:root")?.layer).toBe(0);
    const end = nodes.get("end:root")?.layer ?? 0;
    for (const n of layout.nodes.filter((m) => m.scope === "root"))
      if (n.id !== "end:root") expect(n.layer).toBeLessThan(end);
  });

  test("lays out a blueprint with no stage, and skips what it cannot place", () => {
    const empty = layoutBlueprint({
      scopes: [scope("root", [], [])],
      stages: [],
    });
    expect(empty.nodes.map((n) => n.id)).toEqual(["start:root"]);
    expect(empty.width).toBeGreaterThan(0);
    // A stage named in a scope but not sent, a transition out of the scope, and a scope with no
    // entry in `scopes`: none is drawn, and nothing fails.
    const odd = layoutBlueprint({
      scopes: [scope("root", ["a", "ghost", "inner"], [{ to: "a" }])],
      stages: [
        {
          ...single().stages[0]!,
          name: "a",
          to: [{ to: "elsewhere" }, { to: "end", when: "  " }],
        },
        { ...single().stages[0]!, name: "inner", kind: "scope", to: [] },
      ],
    });
    expect(odd.nodes.map((n) => n.id).toSorted()).toEqual([
      "a",
      "end:root",
      "inner",
      "start:inner",
      "start:root",
    ]);
    expect(odd.edges.find((e) => e.to === "end:root")?.label).toBeUndefined();
  });

  test("keeps forty stages a column of layers a person can read", () => {
    const layout = layoutBlueprint(large());
    expect(layout.width).toBeLessThan(2500);
    expect(layout.height).toBeGreaterThan(layout.width);
    const area = layout.nodes
      .filter((n) => n.kind !== "scope")
      .reduce((sum, n) => sum + n.w * n.h, 0);
    expect(layout.width * layout.height).toBeLessThan(area * 30);
  });
});

describe("clip and readingOrder", () => {
  test("shortens a long text and leaves a short one alone", () => {
    expect(clip("short", 20)).toBe("short");
    expect(clip("a".repeat(60), 10)).toBe(`${"a".repeat(9)}…`);
    expect(clip("two   lines\nhere", 40)).toBe("two lines here");
  });

  test("lists every stage once, a scope followed by what it holds", () => {
    const blueprint = large();
    const order = readingOrder(blueprint).map((e) => e.stage.name);
    expect(new Set(order).size).toBe(order.length);
    expect(order).toHaveLength(blueprint.stages.length);
    expect(order.indexOf("batch-0")).toBeLessThan(order.indexOf("b0-0"));
    expect(order.indexOf("b1-0")).toBeLessThan(order.indexOf("b0-3"));
    expect(order.indexOf("b0-5")).toBeLessThan(order.indexOf("step-6"));
    expect(
      readingOrder({
        scopes: [scope("root", ["ghost"], [])],
        stages: [],
      }),
    ).toEqual([]);
    expect(readingOrder({ scopes: [], stages: [] })).toEqual([]);
  });
});
