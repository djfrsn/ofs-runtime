/**
 * A part of the drawing before it is placed: a card, a start or an end, or the box of a scope with
 * all it holds. It knows where a line may reach it and leave it. Its own zero is where a card of
 * its path begins, so that parts under one another are in line, whatever stands around them.
 */
import type { Box, DrawnLine, DrawnNode, Point } from "./geometry.ts";
import { round } from "./geometry.ts";
import type { Route } from "./routes.ts";

/** An end of the path's line at a part, with the routes inside it that the line takes too. */
export interface PathEnd {
  readonly y: number;
  readonly routes: readonly string[];
}

export interface Part {
  readonly box: Box;
  readonly nodes: readonly DrawnNode[];
  readonly lines: readonly DrawnLine[];
  readonly headings: readonly Point[];
  /** Where the path's line runs through it. */
  readonly rail: number;
  readonly enter: PathEnd;
  readonly leave: PathEnd;
  /** The heights about which lines from the side come in, and go out. */
  readonly inAt: number;
  readonly outAt: number;
  /** From those: how far a line is, how far one of a visit limit, and what several share. */
  readonly near: number;
  readonly far: number;
  readonly span: number;
}

const PORTS = { near: 9, far: 15, span: 18 } as const;

const plainEnd = (y: number): PathEnd => ({ y, routes: [] });

export function cardPart(node: DrawnNode, centre: number): Part {
  return {
    box: node,
    nodes: [node],
    lines: [],
    headings: [],
    rail: node.x + node.w / 2,
    enter: plainEnd(node.y),
    leave: plainEnd(node.y + node.h),
    inAt: node.y + centre,
    outAt: node.y + centre,
    ...PORTS,
  };
}

export const pillPart = (node: DrawnNode, rail: number): Part => ({
  ...cardPart(node, node.h / 2),
  rail,
  near: 5,
  far: 10,
  span: 9,
});

/** The start or the end of a scope inside another: a point on the path's line, and no box. */
export const pointPart = (at: Point): Part => ({
  box: { ...at, w: 0, h: 0 },
  nodes: [],
  lines: [],
  headings: [],
  rail: at.x,
  enter: plainEnd(at.y),
  leave: plainEnd(at.y),
  inAt: at.y,
  outAt: at.y,
  near: 0,
  far: -5,
  span: 0,
});

/** The box of an open scope: lines come in at its head, and go out at its foot. */
export const boxPart = (
  node: DrawnNode,
  inside: Pick<Part, "nodes" | "lines" | "headings" | "rail"> & {
    readonly enter: PathEnd | undefined;
    readonly leave: PathEnd | undefined;
  },
): Part => ({
  box: node,
  nodes: [node, ...inside.nodes],
  lines: inside.lines,
  headings: inside.headings,
  rail: inside.rail,
  enter: inside.enter ?? plainEnd(node.y),
  leave: inside.leave ?? plainEnd(node.y + node.h),
  inAt: node.y + 28,
  outAt: node.y + node.h - 28,
  ...PORTS,
});

/** What is drawn of a part, at another place. */
export function moved(
  part: Pick<Part, "nodes" | "lines" | "headings">,
  dx: number,
  dy: number,
): Pick<Part, "nodes" | "lines" | "headings"> {
  const at = <P extends Point>(p: P): P => ({
    ...p,
    x: round(p.x + dx),
    y: round(p.y + dy),
  });
  return {
    nodes: part.nodes.map(at),
    lines: part.lines.map((line) => ({
      ...line,
      points: line.points.map(at),
    })),
    headings: part.headings.map(at),
  };
}

const lower = (end: PathEnd, dy: number): PathEnd => ({
  ...end,
  y: round(end.y + dy),
});

/** The part at another place. */
export const placed = (part: Part, dx: number, dy: number): Part => ({
  ...part,
  ...moved(part, dx, dy),
  box: { ...part.box, x: round(part.box.x + dx), y: round(part.box.y + dy) },
  rail: round(part.rail + dx),
  enter: lower(part.enter, dy),
  leave: lower(part.leave, dy),
  inAt: round(part.inAt + dy),
  outAt: round(part.outAt + dy),
});

/** How much of a part's box is the label over its card. */
export const tagOf = ({ nodes }: Part) => nodes[0]?.tag?.h ?? 0;

export const rightOf = ({ box }: Part) => box.x + box.w;

/** The height at which a line comes in from a side. */
export const comesIn = (part: Part, limit: boolean) =>
  part.inAt - (limit ? part.far : part.near);

/** The height at which a line goes out to the right. */
export const goesOut = (part: Part, limit: boolean) =>
  part.outAt + (limit ? Math.abs(part.far) : part.near);

/** Whether a line of these routes is dashed: each is taken only at a visit limit. */
export const atLimit = (routes: readonly Route[]) =>
  routes.length > 0 && routes.every((route) => route.by === "limit");
