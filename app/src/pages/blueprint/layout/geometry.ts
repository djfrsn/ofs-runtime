/**
 * What the layout of a blueprint gives, and the sizes it is drawn in. One unit is one pixel at a
 * zoom of 100%.
 */

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * `start` and `end` are boxes in the blueprint's own scope. In a nested scope they are the places
 * on the edge of its card where the work comes in and leaves (`port`).
 */
export type NodeKind = "start" | "end" | "stage" | "gate" | "scope";

export interface DrawnNode extends Box {
  /** `start:<scope>`, `end:<scope>`, `stage:<name>` or `gate:<stage>/<gate>`. */
  readonly id: string;
  readonly kind: NodeKind;
  /** The scope it stands in: `root`, or the name of a scope stage. */
  readonly scope: string;
  /** 0 in the blueprint's own scope. */
  readonly depth: number;
  /** The stage's name: of a stage, of a scope, and of the stage a gate belongs to. */
  readonly stage?: string | undefined;
  /** The gate's name. */
  readonly gate?: string | undefined;
  /** No box is drawn: a place on the edge of a scope's card. */
  readonly port: boolean;
  readonly label: string;
}

export interface DrawnEdge {
  /** `<scope>:<from>:<index>` for a transition, and `link:<gate node>` from a stage to its gate. */
  readonly id: string;
  /** `transition` is one the factory declares; `link` leads from a stage to the gate after it. */
  readonly kind: "transition" | "link";
  /** Node ids. */
  readonly from: string;
  readonly to: string;
  readonly scope: string;
  /** The stage that declares the transition, or `start`. */
  readonly source: string;
  /** Where it leads: a stage's name, or `end`. */
  readonly target: string;
  /** Its place among the transitions of its source: the order they are tried in. */
  readonly index: number;
  readonly when?: string | undefined;
  /** It leads back to a stage the task has passed. */
  readonly back: boolean;
  /** A line of straight parts, each along one axis; the arrow is at the last point. */
  readonly points: readonly Point[];
}

export interface Drawing {
  readonly width: number;
  readonly height: number;
  /** A scope before what it holds. */
  readonly nodes: readonly DrawnNode[];
  readonly edges: readonly DrawnEdge[];
}

/**
 * Every size of the drawing. A node is as high as `--ofs-size-node` (a test holds the two
 * together) and as wide as the design's node at 100%.
 */
export const METRICS = {
  nodeW: 264,
  nodeH: 34,
  /** Between two boxes of one row, and between two rows. */
  colSpace: 40,
  rowSpace: 28,
  /** Between two lines that run side by side. */
  laneStep: 12,
  /** From the outermost box of a scope to the first line beside it. */
  gutter: 26,
  /** From what a scope holds to the sides of its card, and to its lower edge. */
  scopeSide: 32,
  scopeFoot: 20,
  /** A scope's first row stands this much lower, under the name on its card's edge. */
  portRise: 16,
  /** How far a transition of a stage to itself reaches out. */
  selfReach: 16,
  /** Around the whole drawing: room for the ring of a selected node and the mark of a task. */
  around: 8,
} as const;

/** One decimal: short numbers, and the same ones each time. */
export function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

export function contains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}
