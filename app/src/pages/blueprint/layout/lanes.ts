/**
 * The routes that are drawn only when they are asked for: back, ahead, and from a stage that starts
 * on its own. Each runs in a lane beside everything else: at the left between two stages of the
 * path, at the right to and from what stands beside it. Routes to one stage share a lane.
 */
import { type DrawnLine, METRICS, type Point, round } from "./geometry.ts";
import { atLimit, comesIn, type Part, rightOf } from "./part.ts";
import type { Route } from "./routes.ts";

export type LinkLook = "detour" | "other";

/** The routes from one thing to another that share a line. */
export interface Link {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly limit: boolean;
  readonly routes: readonly Route[];
  /** What its lane leads to. */
  readonly key: string;
  /** A way to a detour or back from one is drawn also when the others are not. */
  readonly look: LinkLook;
}

/** A part in its place, as a line finds it. */
export interface Stand {
  readonly part: Part;
  /** It stands beside the path. */
  readonly aside: boolean;
  /** Something stands at its right: the height, under its row, of the line to each key. */
  readonly under?: ((key: string) => number) | undefined;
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
    const key = limit ? `${target}:limit` : target;
    const look = list.some((route) => lookOf(route) === "detour")
      ? "detour"
      : "other";
    return [
      { id: `${id}:other`, source, target, limit, routes: list, key, look },
    ];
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

/** A stage that leads to itself: a small loop at its right. */
const LOOP = {
  usual: { off: 5, reach: 10 },
  limit: { off: 12, reach: 14 },
} as const;

function loop(link: Link, { part }: Stand): DrawnLine {
  const { off, reach } = link.limit ? LOOP.limit : LOOP.usual;
  const x = rightOf(part);
  const from = part.outAt + off;
  const to = part.inAt - off;
  return drawn(link, [
    { x, y: from },
    { x: x + reach, y: from },
    { x: x + reach, y: to },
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
  const steps = Math.max(1, count - 1);
  if (under !== undefined) {
    const room = rightOf(part) - part.rail - 26;
    const x = part.rail + 14 + at * Math.min(8, room / steps);
    return [
      { x, y: part.box.y + part.box.h },
      { x, y: under(link.key) },
    ];
  }
  const first = part.near > 0 ? part.outAt - 1 : part.outAt;
  return [
    {
      x: side === "left" ? part.box.x : rightOf(part),
      y: first + at * Math.min(7, part.span / steps),
    },
  ];
}

function wayIn({ part, under }: Stand, side: Side, link: Link): Point[] {
  if (under !== undefined) {
    const x = part.rail - (link.limit ? 24 : 14);
    return [
      { x, y: under(link.key) },
      { x, y: part.box.y + part.box.h },
    ];
  }
  const x = side === "left" ? part.box.x : rightOf(part);
  return [{ x, y: comesIn(part, link.limit) }];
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

/** Gives each key a lane, the shortest nearest; keys at different heights share one. */
function lanesOf(ways: readonly Way[]): Map<string, number> {
  const spans = new Map<string, { top: number; end: number }>();
  for (const { link, from, to } of ways) {
    const span = spans.get(link.key) ?? { top: from, end: from };
    spans.set(link.key, {
      top: Math.min(span.top, from, to),
      end: Math.max(span.end, from, to),
    });
  }
  const lanes: { top: number; end: number }[][] = [];
  const given = new Map<string, number>();
  const shortest = [...spans].toSorted(
    ([, a], [, b]) => a.end - a.top - (b.end - b.top),
  );
  for (const [key, span] of shortest) {
    const free = lanes.findIndex((held) =>
      held.every(
        (other) =>
          span.end + METRICS.lane < other.top ||
          other.end + METRICS.lane < span.top,
      ),
    );
    const lane = free === -1 ? lanes.length : free;
    (lanes[lane] ??= []).push(span);
    given.set(key, lane);
  }
  return given;
}

export interface Extent {
  readonly left: number;
  readonly right: number;
}

/** The lines of `links`, and how wide the drawing is with them. */
export function drawLinks(
  links: readonly Link[],
  stands: Stands,
  { left, right }: Extent,
  narrow: boolean,
): Extent & { readonly lines: readonly DrawnLine[] } {
  const lines: DrawnLine[] = [];
  const between = { left: new Array<Link>(), right: new Array<Link>() };
  for (const link of links) {
    const source = stands.get(link.source);
    const target = stands.get(link.target);
    if (source !== undefined && source === target)
      lines.push(loop(link, source));
    else if (source?.aside === true || target?.aside === true)
      between.right.push(link);
    else between.left.push(link);
  }
  const reach = { left, right };
  const [first, apart] = narrow
    ? [METRICS.firstCloseLane, METRICS.closeLane]
    : [METRICS.firstLane, METRICS.lane];
  for (const side of ["left", "right"] as const) {
    const ways = waysOn(side, between[side], stands);
    const lanes = lanesOf(ways);
    const laneX = (key: string) => {
      const off = first + (lanes.get(key) ?? 0) * apart;
      return side === "left" ? left - off : right + off;
    };
    for (const { link, out, into, from, to } of ways) {
      // Two in one row share the way under it, and need no lane.
      if (from === to) {
        lines.push(drawn(link, [...out, ...into]));
        continue;
      }
      const x = laneX(link.key);
      reach[side] = (side === "left" ? Math.min : Math.max)(reach[side], x);
      lines.push(drawn(link, [...out, { x, y: from }, { x, y: to }, ...into]));
    }
  }
  return { lines, ...reach };
}
