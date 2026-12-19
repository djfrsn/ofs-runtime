/**
 * Lays one scope's nodes and edges out, with the origin of the result at (0, 0): loops found,
 * layers ranked and ordered, rows and columns placed, the transitions routed, and the scopes its
 * scope stages hold moved into their boxes.
 */
import {
  extent,
  type LayoutNode,
  METRICS,
  round,
  type SubLayout,
  translate,
} from "./geometry.ts";
import { placeColumns, placeRows } from "./positions.ts";
import {
  markBackEdges,
  neighbours,
  orderLayers,
  rank,
  type ScopeEdge,
  type ScopeNode,
} from "./ranks.ts";
import { routeEdges } from "./routes.ts";

export interface Where {
  readonly scope: string;
  readonly depth: number;
  readonly parent?: string;
}

function laidNode(node: ScopeNode, where: Where): LayoutNode {
  const laid: LayoutNode = {
    id: node.id,
    kind: node.kind,
    scope: where.scope,
    depth: where.depth,
    layer: node.rank,
    label: node.label,
    lines: node.lines,
    x: round(node.x),
    y: round(node.y),
    w: round(node.w),
    h: round(node.h),
  };
  if (node.stage !== undefined) laid.stage = node.stage;
  if (where.parent !== undefined) laid.parent = where.parent;
  return laid;
}

export function place(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
  where: Where,
): SubLayout {
  if (nodes.length === 0) return { nodes: [], edges: [], width: 0, height: 0 };
  const discovered = markBackEdges(nodes, edges);
  rank(nodes, edges);
  const near = neighbours(nodes, edges);
  const layers = orderLayers(nodes, discovered, near);
  const bands = placeRows(layers, edges);
  placeColumns(nodes, layers, near);
  const routed = routeEdges(nodes, edges, bands, where);

  // The scope's own boxes, then everything its scope stages hold, moved into place.
  const inner = nodes.flatMap((node) =>
    node.inner === undefined
      ? []
      : [
          translate(
            node.inner,
            node.x + (node.w - node.inner.width) / 2,
            node.y + METRICS.scopeHeadH,
          ),
        ],
  );
  const all: SubLayout = {
    nodes: [
      ...nodes.map((n) => laidNode(n, where)),
      ...inner.flatMap((i) => i.nodes),
    ],
    edges: [...routed, ...inner.flatMap((i) => i.edges)],
    width: 0,
    height: 0,
  };
  const bounds = extent(all.nodes, all.edges);
  const moved = translate(all, -bounds.x, -bounds.y);
  return {
    nodes: moved.nodes,
    edges: moved.edges,
    width: round(bounds.w),
    height: round(bounds.h),
  };
}
