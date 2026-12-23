/**
 * Where the nodes of one scope go, and how its transitions run.
 *
 * The rows stand one under the other, each centred on one line, so a blueprint without branches
 * is a straight column. Between two rows is a band, and beside the scope a gutter on each side;
 * no box ever stands in either. A transition to the next row runs straight down, or through the
 * band on a lane of its own. One that leads back runs through the gutter at the right, one that
 * skips rows through the gutter at the left, as the design draws them: from the side of its box
 * where nothing stands between the box and the gutter, and else out of the band under it and in
 * through the band over its target. So no transition crosses a box.
 */
import { METRICS, type Point } from "./geometry.ts";
import {
  markBackEdges,
  orderRows,
  rank,
  type RankEdge,
  type RankNode,
} from "./ranks.ts";

export interface PlaceNode extends RankNode {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  /** A place on the edge of the scope's card: lines meet it from above and below only. */
  readonly port: boolean;
  /** It stands under the name on its scope's card, so its row is lower. */
  readonly lowered?: boolean;
  x: number;
  y: number;
}

export interface PlaceEdge extends RankEdge<PlaceNode> {
  points: Point[];
}

type Side = "left" | "right";

/** How a transition that is not to the next row runs. */
interface Far {
  readonly edge: PlaceEdge;
  readonly side: Side;
  /** From the side of its box to the side of its target, with no band between. */
  readonly direct: boolean;
}

const mid = (n: PlaceNode): number => n.x + n.w / 2;
const leadsBack = (e: PlaceEdge): boolean => e.back || e.to.rank <= e.from.rank;
const isNear = (e: PlaceEdge): boolean =>
  !leadsBack(e) && e.to.rank === e.from.rank + 1;

function placeColumns(rows: readonly PlaceNode[][]): void {
  for (const row of rows) {
    const boxes = row.reduce((sum, v) => sum + v.w, 0);
    let x = -(boxes + (row.length - 1) * METRICS.colSpace) / 2;
    for (const v of row) {
      v.x = x;
      x += v.w + METRICS.colSpace;
    }
  }
}

/** The lanes of the bands: band `r` is under row `r`, and band -1 over the first row. */
class Bands {
  private readonly taken = new Map<number, number>();

  /** A lane of band `r` for one more line that runs there. */
  take(r: number): number {
    const lane = this.count(r);
    this.taken.set(r, lane + 1);
    return lane;
  }

  count(r: number): number {
    return this.taken.get(r) ?? 0;
  }
}

function farOf(edge: PlaceEdge, rows: readonly PlaceNode[][]): Far {
  const side: Side = leadsBack(edge) ? "right" : "left";
  const outermost = (v: PlaceNode): boolean => {
    const row = rows[v.rank] ?? [];
    return !v.port && (side === "right" ? row.at(-1) : row[0]) === v;
  };
  return { edge, side, direct: outermost(edge.from) && outermost(edge.to) };
}

/** Where each row and each lane of a band is, from the top. */
interface Heights {
  readonly rowY: readonly number[];
  readonly laneY: (r: number, lane: number) => number;
}

function placeRows(rows: readonly PlaceNode[][], bands: Bands): Heights {
  const { rowSpace, laneStep, portRise } = METRICS;
  const extra = (r: number): number =>
    r === 0 && (rows[0] ?? []).some((v) => v.port || v.lowered === true)
      ? portRise
      : 0;
  const bandH = (r: number): number => {
    const lanes = bands.count(r);
    const between = r >= 0 && r < rows.length - 1;
    if (lanes === 0 && !between) return 0;
    return rowSpace + Math.max(0, lanes - 1) * laneStep + extra(r);
  };
  const bandTop: number[] = [];
  const rowY: number[] = [];
  let y = bandH(-1);
  rows.forEach((row, r) => {
    rowY.push(y);
    y += Math.max(0, ...row.map((v) => v.h));
    bandTop.push(y);
    y += bandH(r);
  });
  for (const row of rows) for (const v of row) v.y = rowY[v.rank] ?? 0;
  return {
    rowY,
    laneY: (r, lane) =>
      (r < 0 ? 0 : (bandTop[r] ?? 0) + extra(r)) +
      rowSpace / 2 +
      lane * laneStep,
  };
}

/** The heights at which lines meet the side of a box: spread over it, in the order of the edges. */
function sidePorts(fars: readonly Far[]): Map<PlaceEdge, [number, number]> {
  const at = new Map<string, { edge: PlaceEdge; end: 0 | 1 }[]>();
  for (const { edge, side, direct } of fars) {
    if (!direct) continue;
    for (const end of [0, 1] as const) {
      const key = `${(end === 0 ? edge.from : edge.to).id} ${side}`;
      at.set(key, [...(at.get(key) ?? []), { edge, end }]);
    }
  }
  const ports = new Map<PlaceEdge, [number, number]>();
  for (const list of at.values()) {
    list.forEach(({ edge, end }, i) => {
      const node = end === 0 ? edge.from : edge.to;
      // A scope is met at its head, and left at its foot.
      const zone = Math.min(node.h, METRICS.nodeH);
      const top = end === 0 ? node.y + node.h - zone : node.y;
      const pair = ports.get(edge) ?? [0, 0];
      pair[end] = top + ((i + 1) * zone) / (list.length + 1);
      ports.set(edge, pair);
    });
  }
  return ports;
}

function selfRoute({ from }: PlaceEdge): Point[] {
  const x = from.x + from.w;
  const y = from.y + from.h / 2;
  const out = x + METRICS.selfReach;
  const half = METRICS.laneStep / 2;
  return [
    { x, y: y - half },
    { x: out, y: y - half },
    { x: out, y: y + half },
    { x, y: y + half },
  ];
}

// The shorter a line, the nearer it runs: fewer crossings.
const span = ({ edge }: Far) => Math.abs(edge.to.rank - edge.from.rank);

/** Where each line that goes around the rows runs: a lane of its own at its side. */
function gutters(
  nodes: readonly PlaceNode[],
  fars: readonly Far[],
): Map<PlaceEdge, number> {
  const right = Math.max(...nodes.map((n) => n.x + n.w));
  const left = Math.min(...nodes.map((n) => n.x));
  const gutterX = new Map<PlaceEdge, number>();
  for (const side of ["left", "right"] as const) {
    fars
      .filter((far) => far.side === side)
      .map((far, i) => ({ far, i }))
      .toSorted((a, b) => span(a.far) - span(b.far) || a.i - b.i)
      .forEach(({ far }, lane) => {
        const reach = METRICS.gutter + lane * METRICS.laneStep;
        gutterX.set(far.edge, side === "right" ? right + reach : left - reach);
      });
  }
  return gutterX;
}

/** The lines that go around the rows: from side to side, or out under one row and in over another. */
function routeFar(
  fars: readonly Far[],
  at: {
    readonly gutterX: ReadonlyMap<PlaceEdge, number>;
    readonly ports: ReadonlyMap<PlaceEdge, readonly [number, number]>;
    readonly laneY: (rank: number, lane: number) => number;
    readonly outLane: ReadonlyMap<PlaceEdge, number>;
    readonly inLane: ReadonlyMap<PlaceEdge, number>;
  },
): void {
  const { gutterX, ports, laneY, outLane, inLane } = at;
  for (const { edge, side, direct } of fars) {
    const { from, to } = edge;
    const x = gutterX.get(edge) ?? 0;
    if (direct) {
      const [y1, y2] = ports.get(edge) ?? [0, 0];
      const edgeOf = (n: PlaceNode) => (side === "right" ? n.x + n.w : n.x);
      edge.points = [
        { x: edgeOf(from), y: y1 },
        { x, y: y1 },
        { x, y: y2 },
        { x: edgeOf(to), y: y2 },
      ];
      continue;
    }
    const y1 = laneY(from.rank, outLane.get(edge) ?? 0);
    const y2 = laneY(to.rank - 1, inLane.get(edge) ?? 0);
    edge.points = [
      { x: mid(from), y: from.y + from.h },
      { x: mid(from), y: y1 },
      { x, y: y1 },
      { x, y: y2 },
      { x: mid(to), y: y2 },
      { x: mid(to), y: to.y },
    ];
  }
}

/** Places `nodes` and routes `edges`, in the scope's own coordinates. */
export function placeScope(
  nodes: readonly PlaceNode[],
  edges: readonly PlaceEdge[],
): void {
  if (nodes.length === 0) return;
  const found = markBackEdges(nodes, edges);
  rank(nodes, edges);
  const rows = orderRows(nodes, found, edges);
  placeColumns(rows);

  const loops = edges.filter((e) => e.from === e.to);
  const others = edges.filter((e) => e.from !== e.to);
  const bent = others.filter((e) => isNear(e) && mid(e.from) !== mid(e.to));
  const fars = others.filter((e) => !isNear(e)).map((e) => farOf(e, rows));

  const bands = new Bands();
  /** The lane each line leaves on, and the one a line that came through a gutter arrives on. */
  const outLane = new Map<PlaceEdge, number>();
  const inLane = new Map<PlaceEdge, number>();
  for (const edge of bent) outLane.set(edge, bands.take(edge.from.rank));
  for (const { edge, direct } of fars) {
    if (direct) continue;
    outLane.set(edge, bands.take(edge.from.rank));
    inLane.set(edge, bands.take(edge.to.rank - 1));
  }
  const { laneY } = placeRows(rows, bands);

  const gutterX = gutters(nodes, fars);
  const ports = sidePorts(fars);

  for (const edge of loops) edge.points = selfRoute(edge);
  for (const edge of others) {
    const { from, to } = edge;
    const a = { x: mid(from), y: from.y + from.h };
    const b = { x: mid(to), y: to.y };
    if (isNear(edge)) {
      const y = laneY(from.rank, outLane.get(edge) ?? 0);
      edge.points = a.x === b.x ? [a, b] : [a, { x: a.x, y }, { x: b.x, y }, b];
    }
  }
  routeFar(fars, { gutterX, ports, laneY, outLane, inLane });
}
