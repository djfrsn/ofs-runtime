/**
 * The routes that are drawn only when they are asked for: back, ahead, and from a stage that starts
 * on its own. Each runs in a lane beside everything else: at the left between two stages of the
 * path, at the right to and from what stands beside it. Routes to one stage share a lane, and in a
 * wide window no other routes are in it.
 */
import { type DrawnLine, METRICS, type Point, round } from "./geometry.ts";
import {
  atLimit,
  type Extent,
  fromLane,
  type Part,
  rightOf,
  toDetours,
  toLane,
} from "./part.ts";
import type { Route } from "./routes.ts";

export type LinkLook = "detour" | "other";

/** The routes from one thing to another that share a line. */
export interface Link {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly limit: boolean;
  readonly routes: readonly Route[];
  /** A way to a detour or back from one is drawn also when the others are not. */
  readonly look: LinkLook;
}

/** A part in its place, as a line finds it. */
export interface Stand {
  readonly part: Part;
  /** It stands beside the path. */
  readonly aside: boolean;
  /** Something stands at its right: the height, under its row, of the line to each target. */
  readonly under?: ((target: string) => number) | undefined;
}

export type Stands = ReadonlyMap<string, Stand>;

/** `lookOf` says how a route is drawn in a lane; nothing for one that has a line elsewhere. */
export function linksOf(
  routes: readonly Route[],
  lookOf: (route: Route) => LinkLook | undefined,
): Link[] {
  const links = new Map<string, Route[]>();
  for (const route of routes) {
    if (lookOf(route) === undefined) continue;
    const id = `${route.scope}:${route.source}>${route.target}${route.by === "limit" ? ":limit" : ""}`;
    links.set(id, [...(links.get(id) ?? []), route]);
  }
  return [...links].flatMap(([id, list]) => {
    const [first] = list;
    if (first === undefined) return [];
    const { source, target } = first;
    const limit = atLimit(list);
    const look = list.some((route) => lookOf(route) === "detour")
      ? "detour"
      : "other";
    return [{ id: `${id}:other`, source, target, limit, routes: list, look }];
  });
}

const drawn = (link: Link, points: readonly Point[]): DrawnLine => ({
  id: link.id,
  routes: link.routes.map((route) => route.id),
  look: link.look,
  dashed: link.limit,
  to: `${link.routes[0]?.scope}:${link.target}`,
  points: points
    .map(({ x, y }) => ({ x: round(x), y: round(y) }))
    .filter((p, at, all) => {
      const before = all[at - 1];
      return before === undefined || p.x !== before.x || p.y !== before.y;
    }),
});

/** A stage that leads to itself: how far the loop at its right goes out, and how high it is. */
const LOOP = { usual: 16, limit: 22, high: 20 } as const;

/** Where the loop runs down: outside of the lanes that a box has at its right. */
function loopAt(part: Part, limit: boolean): number {
  const out = limit ? LOOP.limit : LOOP.usual;
  const lanes = part.reach.right > rightOf(part) ? part.reach.right : undefined;
  return lanes === undefined
    ? rightOf(part) + out
    : lanes + out - LOOP.usual + METRICS.closeLane;
}

/** How far to the right a part reaches with the loops of its stage. */
export const withLoops = (
  links: readonly Link[],
  stage: string,
  part: Part,
): number =>
  Math.max(
    part.reach.right,
    ...links
      .filter(({ source, target }) => source === stage && target === stage)
      .map((link) => loopAt(part, link.limit)),
  );

function loop(link: Link, { part }: Stand): DrawnLine {
  const x = rightOf(part);
  const out = loopAt(part, link.limit);
  // It leaves where the line to its detours does; a name in several lines leaves more room.
  const from = toDetours(part);
  const to = Math.min(part.inAt - 11, from - LOOP.high);
  return drawn(link, [
    { x, y: from },
    { x: out, y: from },
    { x: out, y: to },
    { x, y: to },
  ]);
}

type Side = "left" | "right";

/** The way of `link` out of its source: number `at` of the `count` that leave on this side. */
function wayOut(
  { part, under }: Stand,
  side: Side,
  link: Link,
  at: number,
  count: number,
): Point[] {
  if (under !== undefined) {
    const room = rightOf(part) - part.rail - 26;
    const x = part.rail + 14 + at * Math.min(7, room / Math.max(1, count - 1));
    return [
      { x, y: part.box.y + part.box.h },
      { x, y: under(link.target) },
    ];
  }
  const x = side === "left" ? part.box.x : rightOf(part);
  return [{ x, y: toLane(part, at, count) }];
}

function wayIn({ part, under }: Stand, side: Side, link: Link): Point[] {
  if (under !== undefined) {
    const x = part.rail - 14;
    return [
      { x, y: under(link.target) },
      { x, y: part.box.y + part.box.h },
    ];
  }
  const x = side === "left" ? part.box.x : rightOf(part);
  return [{ x, y: fromLane(part) }];
}

interface Way {
  readonly link: Link;
  readonly out: readonly Point[];
  readonly into: readonly Point[];
  readonly from: number;
  readonly to: number;
}

function waysOn(side: Side, links: readonly Link[], stands: Stands): Way[] {
  return links.flatMap((link) => {
    const source = stands.get(link.source);
    const target = stands.get(link.target);
    if (source === undefined || target === undefined) return [];
    const beside = links.filter((other) => other.source === link.source);
    const at = beside.indexOf(link);
    const out = wayOut(source, side, link, at, beside.length);
    const into = wayIn(target, side, link);
    const from = out.at(-1)?.y ?? 0;
    return [{ link, out, into, from, to: into[0]?.y ?? 0 }];
  });
}

/**
 * Gives each target a lane, the shortest nearest. In a narrow window those at different heights
 * share one.
 */
function lanesOf(ways: readonly Way[], narrow: boolean): Map<string, number> {
  const spans = new Map<string, { top: number; end: number }>();
  for (const { link, from, to } of ways) {
    const span = spans.get(link.target) ?? { top: from, end: from };
    spans.set(link.target, {
      top: Math.min(span.top, from, to),
      end: Math.max(span.end, from, to),
    });
  }
  const lanes: { top: number; end: number }[][] = [];
  const given = new Map<string, number>();
  const shortest = [...spans].toSorted(
    ([, a], [, b]) => a.end - a.top - (b.end - b.top),
  );
  for (const [target, span] of shortest) {
    const free = lanes.findIndex(
      (held) =>
        narrow &&
        held.every(
          (other) =>
            span.end + METRICS.lane < other.top ||
            other.end + METRICS.lane < span.top,
        ),
    );
    const lane = free === -1 ? lanes.length : free;
    (lanes[lane] ??= []).push(span);
    given.set(target, lane);
  }
  return given;
}

/** Where the lanes at the right begin: after the loops they run beside, and only those. */
function besideLoops(
  right: number,
  loops: readonly DrawnLine[],
  ways: readonly Way[],
): number {
  const top = Math.min(...ways.flatMap(({ from, to }) => [from, to]));
  const end = Math.max(...ways.flatMap(({ from, to }) => [from, to]));
  const met = loops.filter(({ points }) =>
    points.some(({ y }) => y > top - METRICS.lane && y < end + METRICS.lane),
  );
  return Math.max(right, ...met.flatMap(rightmost));
}

const rightmost = ({ points }: DrawnLine) => points.map((point) => point.x);

/** The lines of `links`, and how wide the drawing is with them. */
export function drawLinks(
  links: readonly Link[],
  stands: Stands,
  { left, right }: Extent,
  narrow: boolean,
): Extent & { readonly lines: readonly DrawnLine[] } {
  const lines: DrawnLine[] = [];
  const loops: DrawnLine[] = [];
  const between = { left: new Array<Link>(), right: new Array<Link>() };
  for (const link of links) {
    const source = stands.get(link.source);
    const target = stands.get(link.target);
    if (source !== undefined && source === target)
      loops.push(loop(link, source));
    else if (source?.aside === true || target?.aside === true)
      between.right.push(link);
    else between.left.push(link);
  }
  const reach = { left, right: Math.max(right, ...loops.flatMap(rightmost)) };
  const [first, apart] = narrow
    ? [METRICS.firstCloseLane, METRICS.closeLane]
    : [METRICS.firstLane, METRICS.lane];
  for (const side of ["left", "right"] as const) {
    const ways = waysOn(side, between[side], stands);
    const lanes = lanesOf(ways, narrow);
    const edge = side === "left" ? left : besideLoops(right, loops, ways);
    const laneX = (target: string) => {
      const off = first + (lanes.get(target) ?? 0) * apart;
      return side === "left" ? edge - off : edge + off;
    };
    for (const { link, out, into, from, to } of ways) {
      // Two in one row share the way under it, and need no lane.
      if (from === to) {
        lines.push(drawn(link, [...out, ...into]));
        continue;
      }
      const x = laneX(link.target);
      reach[side] = (side === "left" ? Math.min : Math.max)(reach[side], x);
      lines.push(drawn(link, [...out, { x, y: from }, { x, y: to }, ...into]));
    }
  }
  return { lines: [...loops, ...lines], ...reach };
}
