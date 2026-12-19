/**
 * Where the nodes of one scope go: each layer one under the other, with a band between two layers
 * tall enough for one row per condition drawn there; inside a layer, left to right with a fixed
 * gap, as near the middle of their neighbours as the gap allows.
 */
import { METRICS } from "./geometry.ts";
import {
  type Neighbours,
  type ScopeEdge,
  type ScopeNode,
  sweep,
} from "./ranks.ts";

/** Which way each edge runs, and the bands between the layers. */
export interface Bands {
  /** Per layer: the edges to the next layer, through the band under it. */
  readonly band: ScopeEdge[][];
  /** Edges that skip layers: down a lane on the right. */
  readonly right: ScopeEdge[];
  /** Loops: down a lane on the left. */
  readonly left: ScopeEdge[];
  /** Per layer: the distance between two lanes of its band. */
  readonly laneY: number[];
  /** Per layer: the height of the band under it. */
  readonly bandH: number[];
  /** Per layer: its top. */
  readonly layerY: number[];
}

export function isBack(edge: ScopeEdge): boolean {
  return edge.back || edge.to.rank <= edge.from.rank;
}

/** Sorts the edges into bands and gutters, and puts every layer at its height. */
export function placeRows(
  layers: readonly ScopeNode[][],
  edges: readonly ScopeEdge[],
): Bands {
  const band: ScopeEdge[][] = layers.map(() => []);
  const right: ScopeEdge[] = [];
  const left: ScopeEdge[] = [];
  for (const edge of edges) {
    if (isBack(edge)) left.push(edge);
    else if (edge.to.rank === edge.from.rank + 1)
      band[edge.from.rank]?.push(edge);
    else right.push(edge);
  }
  const laneY = band.map((list) =>
    list.some((e) => e.when !== undefined) ? METRICS.labelH + 5 : 8,
  );
  const bandH = band.map(
    (list, r) => METRICS.vGap + Math.max(0, list.length - 1) * (laneY[r] ?? 0),
  );
  const layerY: number[] = [];
  let y = 0;
  layers.forEach((layer, r) => {
    layerY.push(y);
    y += Math.max(0, ...layer.map((v) => v.h)) + (bandH[r] ?? 0);
  });
  for (const layer of layers) for (const v of layer) v.y = layerY[v.rank] ?? 0;
  return { band, right, left, laneY, bandH, layerY };
}

/** Packs one layer with a fixed gap, then shifts it as a whole towards where it is wanted. */
function packLayer(
  layer: readonly ScopeNode[],
  desired: readonly number[],
): void {
  let left = -Infinity;
  const placed: number[] = [];
  layer.forEach((v, i) => {
    const half = v.w / 2;
    const mid = Math.max(desired[i] ?? 0, left + METRICS.hGap + half);
    placed.push(mid);
    left = mid + half;
  });
  // A uniform shift keeps the gaps and brings the layer back to where its neighbours want it.
  const drift =
    layer.length > 0
      ? layer.reduce(
          (sum, _v, i) => sum + ((desired[i] ?? 0) - (placed[i] ?? 0)),
          0,
        ) / layer.length
      : 0;
  layer.forEach((v, i) => {
    v.x = (placed[i] ?? 0) + drift - v.w / 2;
  });
}

function centre(v: ScopeNode): number {
  return v.x + v.w / 2;
}

/** Left to right inside each layer: packed first, then four sweeps towards the neighbours. */
export function placeColumns(
  nodes: readonly ScopeNode[],
  layers: readonly ScopeNode[][],
  near: Neighbours,
): void {
  for (const layer of layers) {
    let cursor = 0;
    packLayer(
      layer,
      layer.map((v) => {
        const want = cursor + v.w / 2;
        cursor += v.w + METRICS.hGap;
        return want;
      }),
    );
  }
  for (let pass = 0; pass < 4; pass += 1) {
    const down = pass % 2 === 0;
    for (const r of sweep(layers.length, down)) {
      const layer = layers[r] ?? [];
      packLayer(
        layer,
        layer.map((v) => {
          const list = (down ? near.before : near.after).get(v) ?? [];
          return list.length > 0
            ? list.reduce((sum, u) => sum + centre(u), 0) / list.length
            : centre(v);
        }),
      );
    }
  }
  const minX = Math.min(...nodes.map((n) => n.x));
  for (const node of nodes) node.x -= minX;
}
