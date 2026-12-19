/**
 * What the map's layout produces, the sizes it uses, and the small geometry it needs: boxes,
 * points, labels, the rectangle around a drawing, and moving a drawing. Ported from the current
 * page's `src/ui/web/map-layout.ts`; the same blueprint gives the same numbers as there.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LayoutNodeKind = "start" | "end" | "leaf" | "scope";

export interface LayoutNode extends Rect {
  /** Unique: a stage name, or `start:<scope>` / `end:<scope>`. */
  id: string;
  kind: LayoutNodeKind;
  /** The stage's name, for a `leaf` or `scope` node. */
  stage?: string;
  /** The scope that holds the node: `root`, or the name of a scope stage. */
  scope: string;
  /** The scope stage that holds the node's scope, when it is nested. */
  parent?: string;
  /** 0 in the root scope. */
  depth: number;
  /** Steps from the scope's `start`. */
  layer: number;
  /** The heading drawn in the box. */
  label: string;
  /** Further lines under the heading, in order. */
  lines: string[];
}

export interface LayoutPoint {
  x: number;
  y: number;
}

export interface LayoutLabel extends Rect {
  text: string;
}

export interface LayoutEdge {
  id: string;
  /** Node id. */
  from: string;
  /** Node id. */
  to: string;
  scope: string;
  depth: number;
  /** True when the transition goes back to a stage the task has already passed: a loop. */
  back: boolean;
  /** At least two points; drawn as a polyline, the arrow at the last one. */
  points: LayoutPoint[];
  /** The `when` text, where it is drawn. Absent on an unconditional transition. */
  label?: LayoutLabel;
}

export interface GraphLayout {
  width: number;
  height: number;
  /** Outer scopes before the scopes they hold, so a container is drawn under its contents. */
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

/** A laid-out scope, with its origin at (0, 0) until it is moved into its scope box. */
export interface SubLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

/** Every size the layout uses, in the user units of the SVG (one unit is one CSS pixel at zoom 1). */
export const METRICS = {
  /** Width of one character of the heading, and of a detail line. */
  charW: 7.1,
  lineCharW: 5.9,
  nodeMinW: 156,
  nodeMaxW: 252,
  nodePadX: 26,
  nodeH: 64,
  termW: 86,
  termH: 34,
  /** Least space between two boxes of one layer. */
  hGap: 30,
  /** Height of the band between two layers, before condition labels widen it. */
  vGap: 62,
  scopePadX: 22,
  scopeHeadH: 38,
  scopePadBottom: 22,
  /** Distance between two lanes of the left and right gutters. */
  laneStep: 15,
  /** Distance from the outermost box to the first gutter lane. */
  gutter: 24,
  labelH: 18,
  labelCharW: 5.6,
  labelPadX: 7,
  /** Longest condition text drawn on an edge; the whole text is in the list under the graph. */
  labelMax: 46,
  /** Space around the whole drawing. */
  pad: 28,
} as const;

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** `text` shortened to `max` characters, with an ellipsis when it was cut. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, Math.max(1, max - 1))}…`;
}

/** One decimal keeps the numbers short and the output byte-for-byte stable. */
export function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/** The smallest rectangle around every box, every line and every label. */
export function extent(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
): Rect {
  const xs: number[] = [];
  const ys: number[] = [];
  const seen = (x: number, y: number): void => {
    xs.push(x);
    ys.push(y);
  };
  for (const n of nodes) {
    seen(n.x, n.y);
    seen(n.x + n.w, n.y + n.h);
  }
  for (const e of edges) {
    for (const p of e.points) seen(p.x, p.y);
    if (e.label !== undefined) {
      seen(e.label.x, e.label.y);
      seen(e.label.x + e.label.w, e.label.y + e.label.h);
    }
  }
  if (xs.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

function movedEdge(edge: LayoutEdge, dx: number, dy: number): LayoutEdge {
  const moved: LayoutEdge = {
    ...edge,
    points: edge.points.map((p) => ({
      x: round(p.x + dx),
      y: round(p.y + dy),
    })),
  };
  if (edge.label !== undefined)
    moved.label = {
      ...edge.label,
      x: round(edge.label.x + dx),
      y: round(edge.label.y + dy),
    };
  return moved;
}

export function translate(
  layout: SubLayout,
  dx: number,
  dy: number,
): SubLayout {
  return {
    width: layout.width,
    height: layout.height,
    nodes: layout.nodes.map((n) => ({
      ...n,
      x: round(n.x + dx),
      y: round(n.y + dy),
    })),
    edges: layout.edges.map((e) => movedEdge(e, dx, dy)),
  };
}
