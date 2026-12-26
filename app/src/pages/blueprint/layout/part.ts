/**
 * A part of the drawing before it is placed: a card, a start or an end, or the box of a scope with
 * all it holds. It knows where a line may reach it and leave it. Its own zero is where a card of
 * its path begins, so that parts under one another are in line, whatever stands around them.
 */
import type { Box, DrawnLine, DrawnNode, Point } from "./geometry.ts";
import { round } from "./geometry.ts";
import type { Route } from "./routes.ts";

/** From where to where something reaches, across. */
export interface Extent {
  readonly left: number;
  readonly right: number;
}

/** An end of the path's line at a part, with the routes inside it that the line takes too. */
export interface PathEnd {
  readonly y: number;
  readonly routes: readonly string[];
}

export interface Part {
  readonly box: Box;
  /** With the lanes of the routes inside it, which run outside of its frame. */
  readonly reach: Extent;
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
  readonly ports: Ports;
}

/**
 * Where the lines at a side of a part are, from the height it has for them. Those that leave have
 * one place for the way to its detours, which they share, and others for the lanes.
 */
interface Ports {
  /** Over it: a line out of a lane, and one on which a detour joins the path again. */
  readonly lane: number;
  readonly rejoin: number;
  /** Under it: the way to the detours. */
  readonly detours: number;
  /** Over it the first line to a lane, and how far the last one is under that. */
  readonly first: number;
  readonly span: number;
}

const CARD: Ports = { lane: 14, rejoin: 7, detours: 9, first: 4, span: 21 };
const PILL: Ports = { lane: 12, rejoin: 7, detours: 7, first: 4, span: 9 };
const POINT: Ports = { lane: 0, rejoin: 0, detours: 0, first: 0, span: 0 };

const across = ({ x, w }: Box): Extent => ({ left: x, right: x + w });

const plainEnd = (y: number): PathEnd => ({ y, routes: [] });

export function cardPart(node: DrawnNode, centre: number): Part {
  return {
    box: node,
    reach: across(node),
    nodes: [node],
    lines: [],
    headings: [],
    rail: node.x + node.w / 2,
    enter: plainEnd(node.y),
    leave: plainEnd(node.y + node.h),
    inAt: node.y + centre,
    outAt: node.y + centre,
    ports: CARD,
  };
}

export const pillPart = (node: DrawnNode, rail: number): Part => ({
  ...cardPart(node, node.h / 2),
  rail,
  ports: PILL,
});

/** The start or the end of a scope inside another: a point on the path's line, and no box. */
export const pointPart = (at: Point): Part => ({
  box: { ...at, w: 0, h: 0 },
  reach: { left: at.x, right: at.x },
  nodes: [],
  lines: [],
  headings: [],
  rail: at.x,
  enter: plainEnd(at.y),
  leave: plainEnd(at.y),
  inAt: at.y,
  outAt: at.y,
  ports: POINT,
});

/**
 * The box of an open scope: lines come in at its head, and go out at its foot. There they are half
 * a pixel off those of the last card in it, which leave it to lanes of their own.
 */
export const boxPart = (
  node: DrawnNode,
  inside: Pick<Part, "nodes" | "lines" | "headings" | "rail" | "reach"> & {
    readonly enter: PathEnd | undefined;
    readonly leave: PathEnd | undefined;
  },
): Part => ({
  box: node,
  reach: inside.reach,
  nodes: [node, ...inside.nodes],
  lines: inside.lines,
  headings: inside.headings,
  rail: inside.rail,
  enter: inside.enter ?? plainEnd(node.y),
  leave: inside.leave ?? plainEnd(node.y + node.h),
  inAt: node.y + 29,
  outAt: node.y + node.h - 31.5,
  ports: CARD,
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
  reach: {
    left: round(part.reach.left + dx),
    right: round(part.reach.right + dx),
  },
  rail: round(part.rail + dx),
  enter: lower(part.enter, dy),
  leave: lower(part.leave, dy),
  inAt: round(part.inAt + dy),
  outAt: round(part.outAt + dy),
});

/** How much of a part's box is the label over its card. */
export const tagOf = ({ nodes }: Part) => nodes[0]?.tag?.h ?? 0;

export const rightOf = ({ box }: Part) => box.x + box.w;

/** The height at which a line comes in from a lane, and at which a detour joins the path. */
export const fromLane = ({ inAt, ports }: Part) => inAt - ports.lane;
export const rejoinsAt = ({ inAt, ports }: Part) => inAt - ports.rejoin;

/** The height of the one line out to every detour of a part. */
export const toDetours = ({ outAt, ports }: Part) => outAt + ports.detours;

/** The height of line number `at` of the `count` that leave a part for lanes. */
export const toLane = ({ outAt, ports }: Part, at: number, count: number) =>
  outAt - ports.first + at * Math.min(7, ports.span / Math.max(1, count - 1));

/** Whether a line of these routes is dashed: each is taken only at a visit limit. */
export const atLimit = (routes: readonly Route[]) =>
  routes.length > 0 && routes.every((route) => route.by === "limit");
