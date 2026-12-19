/**
 * The layout of a factory blueprint: a pure function from the blueprint the server sends to boxes
 * and polylines. No DOM, no measurement, no clock and no randomness, so the same blueprint always
 * lays out the same way. Ported from the current page (`src/ui/web/map-layout.ts`), whose numbers
 * it gives exactly.
 *
 * It is a layered (Sugiyama-style) layout, one layer per step away from the scope's `start`:
 *
 *  1. Each scope is laid out on its own, innermost first; a scope stage becomes a box that holds
 *     its scope's whole drawing, so nesting is drawn as nesting.
 *  2. A depth-first walk from `start` marks the edges that go back to a stage already on the path:
 *     the loops, kept out of the layering and drawn down the left-hand side.
 *  3. The forward edges give each node its layer by longest path; inside a layer the nodes are
 *     ordered by repeated averaging over their neighbours and placed with a fixed gap.
 *  4. Transitions between neighbouring layers run through the band between them, each on a lane of
 *     its own; a final pass pushes any label clear of the others and of the boxes.
 *
 * Text is measured by character count: the view clips what does not fit, and every text is also
 * in the list under the graph.
 */
import type {
  MapBlueprintView,
  MapScopeView,
  MapStageView,
} from "../../../../../src/ui/server/api-types.ts";
import {
  extent,
  type GraphLayout,
  type LayoutEdge,
  type LayoutNode,
  METRICS,
  overlaps,
  type Rect,
  round,
  translate,
} from "./geometry.ts";
import { ScopeBuilder } from "./scope-graph.ts";

/**
 * Moves any label that still lands on another label (or on a box) down until it is clear. The
 * bands are already tall enough for one row per condition, so this only has work to do where a
 * loop or a skipping transition brought a label to the side.
 */
function separateLabels(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
): void {
  const obstacles: Rect[] = nodes.map((n) =>
    n.kind === "scope"
      ? { x: n.x, y: n.y, w: n.w, h: METRICS.scopeHeadH }
      : { x: n.x, y: n.y, w: n.w, h: n.h },
  );
  const placed: Rect[] = [];
  /** Nothing drawn so far reaches below this line, so a label put under it is clear of everything. */
  let clearBelow = obstacles.reduce((low, o) => Math.max(low, o.y + o.h), 0);
  // Labels drawn between two layers keep their row; the ones on the gutters give way.
  const ordered = edges
    .flatMap((e) => (e.label === undefined ? [] : [{ e, label: e.label }]))
    .map(({ e, label }, i) => ({
      label,
      i,
      side: e.back || e.points.length > 4 ? 1 : 0,
    }))
    .toSorted((a, b) => a.side - b.side || a.i - b.i);
  for (const { label } of ordered) {
    const hits = (): boolean =>
      placed.some((r) => overlaps(label, r)) ||
      obstacles.some((r) => overlaps(label, r));
    while (hits()) {
      if (label.y + METRICS.labelH + 4 > clearBelow) {
        label.y = round(clearBelow + 4);
        break;
      }
      label.y = round(label.y + METRICS.labelH + 4);
    }
    placed.push(label);
    clearBelow = Math.max(clearBelow, label.y + label.h);
  }
}

/**
 * The drawing of a blueprint. The same blueprint always gives the same numbers; nothing but the
 * blueprint goes in.
 */
export function layoutBlueprint(blueprint: MapBlueprintView): GraphLayout {
  const root = new ScopeBuilder(blueprint).layout("root", 0);
  separateLabels(root.nodes, root.edges);
  const bounds = extent(root.nodes, root.edges);
  const moved = translate(root, METRICS.pad - bounds.x, METRICS.pad - bounds.y);
  // Outer scopes first, so the view draws a container under what it holds.
  const nodes = moved.nodes.toSorted((a, b) => a.depth - b.depth);
  return {
    width: round(bounds.w + 2 * METRICS.pad),
    height: round(bounds.h + 2 * METRICS.pad),
    nodes,
    edges: moved.edges,
  };
}

export interface ReadingEntry {
  readonly stage: MapStageView;
  readonly scope: MapScopeView;
}

/** The stages in reading order, a scope stage followed by what it holds: the text alternative. */
export function readingOrder(blueprint: MapBlueprintView): ReadingEntry[] {
  const scopes = new Map(blueprint.scopes.map((s) => [s.name, s]));
  const stages = new Map(blueprint.stages.map((s) => [s.name, s]));
  const out: ReadingEntry[] = [];
  const walk = (scopeName: string): void => {
    const scope = scopes.get(scopeName);
    if (scope === undefined) return;
    for (const name of scope.stages) {
      const stage = stages.get(name);
      if (stage === undefined) continue;
      out.push({ stage, scope });
      if (stage.kind === "scope") walk(stage.name);
    }
  };
  walk("root");
  return out;
}
