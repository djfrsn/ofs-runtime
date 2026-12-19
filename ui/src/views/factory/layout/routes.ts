/**
 * The lines of one scope's transitions. The gutters sit outside every box and each routed edge
 * gets a lane of its own: a transition to the next layer runs through the band between them, one
 * that skips layers down a lane on the right, and a loop down a lane on the left, out of the top of
 * its box and back in above its target, so it never runs through another box.
 */
import {
  clip,
  type LayoutEdge,
  type LayoutLabel,
  type LayoutPoint,
  METRICS,
  round,
} from "./geometry.ts";
import { type Bands, isBack } from "./positions.ts";
import type { ScopeEdge, ScopeNode } from "./ranks.ts";

type Anchor = "centre" | "left" | "right";

interface Route {
  readonly points: LayoutPoint[];
  readonly at: LayoutPoint;
  readonly anchor: Anchor;
}

/** Where a loop leaves or enters a box: near its left corner. */
function corner(n: ScopeNode): number {
  return n.x + Math.min(24, n.w / 3);
}

function loopRoute(edge: ScopeEdge, lane: number): Route {
  const { from, to } = edge;
  const x = -(METRICS.gutter + lane * METRICS.laneStep);
  if (from === to) {
    const mid = from.y + from.h / 2;
    return {
      points: [
        { x: from.x, y: mid - 9 },
        { x, y: mid - 9 },
        { x, y: mid + 9 },
        { x: from.x, y: mid + 9 },
      ],
      at: { x: x - 6, y: mid },
      anchor: "right",
    };
  }
  // Up out of the box, across the band above its layer (where no box is), down the left-hand lane
  // and back in above the target.
  const aboveFrom = from.y - 13;
  const aboveTo = to.y - 13;
  return {
    points: [
      { x: corner(from), y: from.y },
      { x: corner(from), y: aboveFrom },
      { x, y: aboveFrom },
      { x, y: aboveTo },
      { x: corner(to), y: aboveTo },
      { x: corner(to), y: to.y },
    ],
    at: { x: x - 6, y: (aboveFrom + aboveTo) / 2 },
    anchor: "right",
  };
}

function bandRoute(edge: ScopeEdge, lane: number, bands: Bands): Route {
  const { from, to } = edge;
  const fromCentre = from.x + from.w / 2;
  const toCentre = to.x + to.w / 2;
  const y =
    (bands.layerY[to.rank] ?? 0) -
    (bands.bandH[from.rank] ?? 0) +
    METRICS.vGap / 2 +
    lane * (bands.laneY[from.rank] ?? 0);
  return {
    points: [
      { x: fromCentre, y: from.y + from.h },
      { x: fromCentre, y },
      { x: toCentre, y },
      { x: toCentre, y: to.y },
    ],
    at: { x: (fromCentre + toCentre) / 2, y },
    anchor: "centre",
  };
}

function skipRoute(edge: ScopeEdge, lane: number, rightX: number): Route {
  const { from, to } = edge;
  const fromCentre = from.x + from.w / 2;
  const toCentre = to.x + to.w / 2;
  const x = rightX + METRICS.gutter + lane * METRICS.laneStep;
  const yA = from.y + from.h + 14;
  const yB = to.y - 14;
  return {
    points: [
      { x: fromCentre, y: from.y + from.h },
      { x: fromCentre, y: yA },
      { x, y: yA },
      { x, y: yB },
      { x: toCentre, y: yB },
      { x: toCentre, y: to.y },
    ],
    at: { x: x + 6, y: (yA + yB) / 2 },
    anchor: "left",
  };
}

function labelOf(when: string, route: Route): LayoutLabel {
  const text = clip(when, METRICS.labelMax);
  const w = round(text.length * METRICS.labelCharW + 2 * METRICS.labelPadX);
  const x =
    route.anchor === "centre"
      ? route.at.x - w / 2
      : route.anchor === "left"
        ? route.at.x
        : route.at.x - w;
  return {
    text,
    x: round(x),
    y: round(route.at.y - METRICS.labelH / 2),
    w,
    h: METRICS.labelH,
  };
}

/** The lane of each edge inside its band or its gutter. */
function lanes(bands: Bands): Map<ScopeEdge, number> {
  const lane = new Map<ScopeEdge, number>();
  bands.right.forEach((e, i) => lane.set(e, i));
  bands.left.forEach((e, i) => lane.set(e, i));
  for (const band of bands.band) band.forEach((e, i) => lane.set(e, i));
  return lane;
}

export function routeEdges(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
  bands: Bands,
  where: { readonly scope: string; readonly depth: number },
): LayoutEdge[] {
  const rightX = Math.max(...nodes.map((n) => n.x + n.w));
  const laneOf = lanes(bands);
  return edges.map((edge) => {
    const lane = laneOf.get(edge) ?? 0;
    const back = isBack(edge);
    const route = back
      ? loopRoute(edge, lane)
      : edge.to.rank === edge.from.rank + 1
        ? bandRoute(edge, lane, bands)
        : skipRoute(edge, lane, rightX);
    const laid: LayoutEdge = {
      id: `${where.scope}:${edge.from.id}->${edge.to.id}:${edge.seq}`,
      from: edge.from.id,
      to: edge.to.id,
      scope: where.scope,
      depth: where.depth,
      back,
      points: route.points.map((p) => ({ x: round(p.x), y: round(p.y) })),
    };
    if (edge.when !== undefined) laid.label = labelOf(edge.when, route);
    return laid;
  });
}
