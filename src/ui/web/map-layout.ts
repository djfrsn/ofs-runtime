/**
 * The layout of a factory blueprint: a pure function from the blueprint the server sends to boxes
 * and polylines. No DOM, no measurement, no dependency, no clock and no randomness, so the same
 * blueprint always lays out the same way and the function can be tested on its own
 * (`test/ui/map-layout.test.ts`).
 *
 * It is a layered (Sugiyama-style) layout, one layer per step away from the scope's `start`:
 *
 *  1. Each scope is laid out on its own, innermost first; a scope stage becomes a box that holds
 *     its scope's whole drawing, so nesting is drawn as nesting.
 *  2. A depth-first walk from `start`, following the stages and their transitions in the order the
 *     factory declares them, marks the edges that go back to a stage already on the path. Those
 *     are the loops: they are kept out of the layering and drawn down the left-hand side.
 *  3. The remaining (forward) edges give each node its layer by longest path. Inside a layer the
 *     nodes are ordered by repeated averaging over their neighbours, always with a stable
 *     tie-break, and then placed left to right with a fixed gap, so two boxes never overlap.
 *  4. Transitions between neighbouring layers run through the band between them, each on a lane of
 *     its own; a transition that skips layers runs down a lane on the right. The band is made tall
 *     enough for one row per condition, so no two condition labels can land on each other; a final
 *     pass pushes any remaining label clear of the others and of the boxes.
 *
 * Text is measured by character count (there is no font here): the view clips what does not fit
 * with CSS, and every text is also in the list under the graph.
 */
import type {
  MapBlueprintView,
  MapEdgeView,
  MapScopeView,
  MapStageView,
} from "../server/api-types.js";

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

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** `text` shortened to `max` characters, with an ellipsis when it was cut. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, Math.max(1, max - 1))}…`;
}

function round(value: number): number {
  // One decimal keeps the numbers short and the output byte-for-byte stable.
  return Math.round(value * 10) / 10;
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/**
 * The lines a stage box shows, under its name. A review stage shows that the reviewer is chosen
 * for each task, not the first model of its role mapping: that one reviews no more than any other
 * candidate does (decision 191).
 */
function stageLines(stage: MapStageView): string[] {
  const lines = [
    stage.worker,
    stage.reviewers !== undefined
      ? "reviewer chosen per task"
      : `${stage.adapter} · ${stage.model}`,
  ];
  const marks: string[] = [stage.session];
  if (stage.conversation === "fresh") marks.push("fresh session");
  if (stage.checks.length > 0)
    marks.push(
      `${stage.checks.length} check${stage.checks.length === 1 ? "" : "s"}`,
    );
  if (stage.gates.length > 0)
    marks.push(
      `${stage.gates.length} gate${stage.gates.length === 1 ? "" : "s"}`,
    );
  if (stage.maxVisits !== 5) marks.push(`max ${stage.maxVisits} visits`);
  lines.push(marks.join(" · "));
  return lines;
}

function nodeWidth(label: string, lines: readonly string[]): number {
  const widest = Math.max(
    label.length * METRICS.charW,
    ...lines.map((l) => l.length * METRICS.lineCharW),
  );
  return round(
    clamp(widest + METRICS.nodePadX, METRICS.nodeMinW, METRICS.nodeMaxW),
  );
}

// ---------------------------------------------------------------------------
// One scope
// ---------------------------------------------------------------------------

interface ScopeNode {
  id: string;
  kind: LayoutNodeKind;
  stage?: string;
  label: string;
  lines: string[];
  w: number;
  h: number;
  /** The laid-out contents of a scope stage, still at its own origin. */
  inner?: SubLayout;
  x: number;
  y: number;
  rank: number;
}

interface ScopeEdge {
  /** Index in `nodes`. */
  from: number;
  to: number;
  when?: string;
  back: boolean;
  /** Order of creation over the whole blueprint: the tie-break that keeps the layout stable. */
  seq: number;
}

interface SubLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

class Builder {
  private readonly scopes = new Map<string, MapScopeView>();
  private readonly stages = new Map<string, MapStageView>();
  private seq = 0;

  constructor(blueprint: MapBlueprintView) {
    for (const scope of blueprint.scopes) this.scopes.set(scope.name, scope);
    for (const stage of blueprint.stages) this.stages.set(stage.name, stage);
  }

  layout(
    scopeName: string,
    depth: number,
    parent: string | undefined,
  ): SubLayout {
    const scope = this.scopes.get(scopeName);
    const nodes: ScopeNode[] = [];
    const index = new Map<string, number>();
    const add = (node: Omit<ScopeNode, "x" | "y" | "rank">): number => {
      index.set(node.id, nodes.length);
      nodes.push({ ...node, x: 0, y: 0, rank: 0 });
      return nodes.length - 1;
    };

    const startId = `start:${scopeName}`;
    add({
      id: startId,
      kind: "start",
      label: "start",
      lines: [],
      w: METRICS.termW,
      h: METRICS.termH,
    });
    for (const name of scope?.stages ?? []) {
      const stage = this.stages.get(name);
      if (!stage) continue;
      const label = stage.displayName ?? stage.name;
      if (stage.kind === "scope") {
        const inner = this.layout(stage.name, depth + 1, stage.name);
        const lines = [
          stage.worker,
          `${stage.adapter} · ${stage.model}`,
          `scope · ${stage.session}`,
        ];
        const headW = nodeWidth(label, lines);
        add({
          id: stage.name,
          kind: "scope",
          stage: stage.name,
          label,
          lines,
          w: round(Math.max(inner.width + 2 * METRICS.scopePadX, headW)),
          h: round(inner.height + METRICS.scopeHeadH + METRICS.scopePadBottom),
          inner,
        });
      } else {
        const lines = stageLines(stage);
        add({
          id: stage.name,
          kind: "leaf",
          stage: stage.name,
          label,
          lines,
          w: nodeWidth(label, lines),
          h: METRICS.nodeH,
        });
      }
    }

    // Edges, in the order the factory declares them: start first, then each stage's transitions.
    const edges: ScopeEdge[] = [];
    const endId = `end:${scopeName}`;
    const link = (fromId: string, edge: MapEdgeView): void => {
      const from = index.get(fromId);
      if (from === undefined) return;
      let toId = edge.to;
      if (edge.to === "end") {
        toId = endId;
        if (!index.has(endId))
          add({
            id: endId,
            kind: "end",
            label: "end",
            lines: [],
            w: METRICS.termW,
            h: METRICS.termH,
          });
      }
      const to = index.get(toId);
      // A transition out of the scope is reported by validation; the map simply does not draw it.
      if (to === undefined) return;
      const made: ScopeEdge = { from, to, back: false, seq: this.seq++ };
      if (edge.when !== undefined && edge.when.trim() !== "")
        made.when = edge.when;
      edges.push(made);
    };
    for (const edge of scope?.start ?? []) link(startId, edge);
    for (const name of scope?.stages ?? []) {
      const stage = this.stages.get(name);
      if (stage) for (const edge of stage.to) link(stage.name, edge);
    }

    return place(nodes, edges, {
      scope: scopeName,
      depth,
      ...(parent !== undefined ? { parent } : {}),
    });
  }
}

/** Outgoing edge indices of each node, in edge order. */
function outgoing(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
): number[][] {
  const out: number[][] = nodes.map(() => []);
  edges.forEach((edge, i) => out[edge.from]?.push(i));
  return out;
}

/**
 * Marks every edge that closes a loop, by a depth-first walk from `start` that follows the edges
 * in declaration order. An edge whose target is still on the walk's path (or is its own source)
 * goes back; everything else goes forward.
 */
function markBackEdges(
  nodes: readonly ScopeNode[],
  edges: ScopeEdge[],
): number[] {
  const out = outgoing(nodes, edges);
  const colour = new Uint8Array(nodes.length);
  const found: number[] = [];
  const walk = (root: number): void => {
    colour[root] = 1;
    found.push(root);
    const stack: Array<{ v: number; i: number }> = [{ v: root, i: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1] as { v: number; i: number };
      const list = out[top.v] as number[];
      if (top.i >= list.length) {
        colour[top.v] = 2;
        stack.pop();
        continue;
      }
      const edge = edges[list[top.i++] as number] as ScopeEdge;
      const next = edge.to;
      if (next === top.v || colour[next] === 1) {
        edge.back = true;
        continue;
      }
      if (colour[next] === 0) {
        colour[next] = 1;
        found.push(next);
        stack.push({ v: next, i: 0 });
      }
    }
  };
  walk(0);
  // A stage no transition reaches is reported by validation; it is still drawn, after the rest.
  for (let v = 0; v < nodes.length; v += 1) if (colour[v] === 0) walk(v);
  return found;
}

/** Steps from `start` along the forward edges (longest path), with `end` always last. */
function rank(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
): number[] {
  const ranks = new Array<number>(nodes.length).fill(0);
  const forward = edges.filter((e) => !e.back);
  const indegree = new Array<number>(nodes.length).fill(0);
  const out: number[][] = nodes.map(() => []);
  for (const edge of forward) {
    indegree[edge.to] = (indegree[edge.to] as number) + 1;
    out[edge.from]?.push(edge.to);
  }
  const queue: number[] = [];
  for (let v = 0; v < nodes.length; v += 1)
    if (indegree[v] === 0) queue.push(v);
  for (let head = 0; head < queue.length; head += 1) {
    const v = queue[head] as number;
    for (const w of out[v] as number[]) {
      ranks[w] = Math.max(ranks[w] as number, (ranks[v] as number) + 1);
      indegree[w] = (indegree[w] as number) - 1;
      if (indegree[w] === 0) queue.push(w);
    }
  }
  const end = nodes.findIndex((n) => n.kind === "end");
  if (end >= 0) {
    const others = ranks.filter((_, i) => i !== end);
    ranks[end] = others.length > 0 ? Math.max(...others) + 1 : 1;
  }
  return ranks;
}

interface Where {
  scope: string;
  depth: number;
  parent?: string;
}

/** Lays one scope's nodes and edges out, with the origin of the result at (0, 0). */
function place(
  nodes: ScopeNode[],
  edges: ScopeEdge[],
  where: Where,
): SubLayout {
  if (nodes.length === 0) return { nodes: [], edges: [], width: 0, height: 0 };
  const discovered = markBackEdges(nodes, edges);
  const ranks = rank(nodes, edges);
  nodes.forEach((node, i) => (node.rank = ranks[i] as number));

  const maxRank = Math.max(...ranks);
  const discoveredAt = new Array<number>(nodes.length).fill(nodes.length);
  discovered.forEach((v, i) => (discoveredAt[v] = i));
  const layers: number[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (let v = 0; v < nodes.length; v += 1)
    (layers[ranks[v] as number] as number[]).push(v);
  for (const layer of layers)
    layer.sort(
      (a, b) =>
        (discoveredAt[a] as number) - (discoveredAt[b] as number) || a - b,
    );

  const order = new Array<number>(nodes.length).fill(0);
  const setOrder = () =>
    layers.forEach((layer) => layer.forEach((v, i) => (order[v] = i)));
  setOrder();

  const forward = edges.filter((e) => !e.back && e.from !== e.to);
  const predecessors: number[][] = nodes.map(() => []);
  const successors: number[][] = nodes.map(() => []);
  for (const edge of forward) {
    predecessors[edge.to]?.push(edge.from);
    successors[edge.from]?.push(edge.to);
  }

  // Four sweeps of neighbour averaging, down then up, with the current position as the tie-break.
  for (let pass = 0; pass < 4; pass += 1) {
    const down = pass % 2 === 0;
    const ranksInPass = down
      ? [...layers.keys()].slice(1)
      : [...layers.keys()].slice(0, -1).reverse();
    for (const r of ranksInPass) {
      const layer = layers[r] as number[];
      const keyed = layer.map((v, i) => {
        const neighbours = (down ? predecessors[v] : successors[v]) as number[];
        const sum = neighbours.reduce(
          (total, u) => total + (order[u] as number),
          0,
        );
        return {
          v,
          key: neighbours.length > 0 ? sum / neighbours.length : i,
          i,
        };
      });
      keyed.sort((a, b) => a.key - b.key || a.i - b.i);
      layers[r] = keyed.map((k) => k.v);
      setOrder();
    }
  }

  // Heights of the layers, and of the band between each pair (one row per condition drawn there).
  const layerH = layers.map((layer) =>
    Math.max(0, ...layer.map((v) => (nodes[v] as ScopeNode).h)),
  );
  const bandEdges: ScopeEdge[][] = layers.map(() => []);
  const gutterRight: ScopeEdge[] = [];
  const gutterLeft: ScopeEdge[] = [];
  for (const edge of edges) {
    const from = nodes[edge.from] as ScopeNode;
    const to = nodes[edge.to] as ScopeNode;
    if (edge.back || to.rank <= from.rank) gutterLeft.push(edge);
    else if (to.rank === from.rank + 1)
      (bandEdges[from.rank] as ScopeEdge[]).push(edge);
    else gutterRight.push(edge);
  }
  const laneY = bandEdges.map((band) =>
    band.some((e) => e.when !== undefined) ? METRICS.labelH + 5 : 8,
  );
  const bandH = bandEdges.map(
    (band, r) =>
      METRICS.vGap + Math.max(0, band.length - 1) * (laneY[r] as number),
  );
  const layerY: number[] = [];
  let y = 0;
  for (let r = 0; r <= maxRank; r += 1) {
    layerY.push(y);
    y += (layerH[r] as number) + (bandH[r] as number);
  }
  for (const layer of layers)
    for (const v of layer)
      (nodes[v] as ScopeNode).y = layerY[
        (nodes[v] as ScopeNode).rank
      ] as number;

  // Left to right inside each layer: start from the neighbours' average, then pack with a fixed gap.
  const packLayer = (layer: number[], desired: number[]): void => {
    let left = -Infinity;
    const placed: number[] = [];
    layer.forEach((v, i) => {
      const half = (nodes[v] as ScopeNode).w / 2;
      const centre = Math.max(desired[i] as number, left + METRICS.hGap + half);
      placed.push(centre);
      left = centre + half;
    });
    // A uniform shift keeps the gaps and brings the layer back to where its neighbours want it.
    const drift =
      layer.length > 0
        ? layer.reduce(
            (sum, _v, i) =>
              sum + ((desired[i] as number) - (placed[i] as number)),
            0,
          ) / layer.length
        : 0;
    layer.forEach(
      (v, i) =>
        ((nodes[v] as ScopeNode).x =
          (placed[i] as number) + drift - (nodes[v] as ScopeNode).w / 2),
    );
  };
  const centre = (v: number): number =>
    (nodes[v] as ScopeNode).x + (nodes[v] as ScopeNode).w / 2;
  for (const layer of layers) {
    let cursor = 0;
    packLayer(
      layer,
      layer.map((v) => {
        const want = cursor + (nodes[v] as ScopeNode).w / 2;
        cursor += (nodes[v] as ScopeNode).w + METRICS.hGap;
        return want;
      }),
    );
  }
  for (let pass = 0; pass < 4; pass += 1) {
    const down = pass % 2 === 0;
    const ranksInPass = down
      ? [...layers.keys()].slice(1)
      : [...layers.keys()].slice(0, -1).reverse();
    for (const r of ranksInPass) {
      const layer = layers[r] as number[];
      packLayer(
        layer,
        layer.map((v) => {
          const neighbours = (
            down ? predecessors[v] : successors[v]
          ) as number[];
          return neighbours.length > 0
            ? neighbours.reduce((sum, u) => sum + centre(u), 0) /
                neighbours.length
            : centre(v);
        }),
      );
    }
  }
  const minX = Math.min(...nodes.map((n) => n.x));
  for (const node of nodes) node.x -= minX;

  // Routing. The gutters sit outside every box; each routed edge gets a lane of its own.
  const rightX = Math.max(...nodes.map((n) => n.x + n.w));
  const laneOf = new Map<ScopeEdge, number>();
  gutterRight.forEach((e, i) => laneOf.set(e, i));
  gutterLeft.forEach((e, i) => laneOf.set(e, i));
  const bandLane = new Map<ScopeEdge, number>();
  bandEdges.forEach((band) => band.forEach((e, i) => bandLane.set(e, i)));

  const out: LayoutEdge[] = [];
  for (const edge of edges) {
    const from = nodes[edge.from] as ScopeNode;
    const to = nodes[edge.to] as ScopeNode;
    const fromCentre = from.x + from.w / 2;
    const toCentre = to.x + to.w / 2;
    let points: LayoutPoint[];
    let labelAt: LayoutPoint;
    let labelAnchor: "centre" | "left" | "right" = "centre";
    const back = edge.back || to.rank <= from.rank;
    if (back) {
      const lane = METRICS.gutter + (laneOf.get(edge) ?? 0) * METRICS.laneStep;
      const x = -lane;
      if (edge.from === edge.to) {
        const mid = from.y + from.h / 2;
        points = [
          { x: from.x, y: mid - 9 },
          { x, y: mid - 9 },
          { x, y: mid + 9 },
          { x: from.x, y: mid + 9 },
        ];
        labelAt = { x: x - 6, y: mid };
      } else {
        // Up out of the box, across the band above its layer (where no box is), down the left-hand
        // lane and back in above the target: a loop never runs through another box.
        const corner = (n: ScopeNode): number => n.x + Math.min(24, n.w / 3);
        const aboveFrom = from.y - 13;
        const aboveTo = to.y - 13;
        points = [
          { x: corner(from), y: from.y },
          { x: corner(from), y: aboveFrom },
          { x, y: aboveFrom },
          { x, y: aboveTo },
          { x: corner(to), y: aboveTo },
          { x: corner(to), y: to.y },
        ];
        labelAt = { x: x - 6, y: (aboveFrom + aboveTo) / 2 };
      }
      labelAnchor = "right";
    } else if (to.rank === from.rank + 1) {
      const band = layerY[to.rank] as number;
      const lane =
        band -
        (bandH[from.rank] as number) +
        METRICS.vGap / 2 +
        (bandLane.get(edge) ?? 0) * (laneY[from.rank] as number);
      points = [
        { x: fromCentre, y: from.y + from.h },
        { x: fromCentre, y: lane },
        { x: toCentre, y: lane },
        { x: toCentre, y: to.y },
      ];
      labelAt = { x: (fromCentre + toCentre) / 2, y: lane };
    } else {
      const lane =
        rightX + METRICS.gutter + (laneOf.get(edge) ?? 0) * METRICS.laneStep;
      const yA = from.y + from.h + 14;
      const yB = to.y - 14;
      points = [
        { x: fromCentre, y: from.y + from.h },
        { x: fromCentre, y: yA },
        { x: lane, y: yA },
        { x: lane, y: yB },
        { x: toCentre, y: yB },
        { x: toCentre, y: to.y },
      ];
      labelAt = { x: lane + 6, y: (yA + yB) / 2 };
      labelAnchor = "left";
    }
    const laid: LayoutEdge = {
      id: `${where.scope}:${from.id}->${to.id}:${edge.seq}`,
      from: from.id,
      to: to.id,
      scope: where.scope,
      depth: where.depth,
      back,
      points: points.map((p) => ({ x: round(p.x), y: round(p.y) })),
    };
    if (edge.when !== undefined) {
      const text = clip(edge.when, METRICS.labelMax);
      const w = round(text.length * METRICS.labelCharW + 2 * METRICS.labelPadX);
      const x =
        labelAnchor === "centre"
          ? labelAt.x - w / 2
          : labelAnchor === "left"
            ? labelAt.x
            : labelAt.x - w;
      laid.label = {
        text,
        x: round(x),
        y: round(labelAt.y - METRICS.labelH / 2),
        w,
        h: METRICS.labelH,
      };
    }
    out.push(laid);
  }

  // The scope's own box, then everything its scope stages hold, moved into place.
  const laidNodes: LayoutNode[] = nodes.map((node) => {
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
  });
  const inner: Array<{ nodes: LayoutNode[]; edges: LayoutEdge[] }> = [];
  nodes.forEach((node) => {
    if (!node.inner) return;
    const dx = node.x + (node.w - node.inner.width) / 2;
    const dy = node.y + METRICS.scopeHeadH;
    inner.push(translate(node.inner, dx, dy));
  });

  const all = {
    nodes: [...laidNodes, ...inner.flatMap((i) => i.nodes)],
    edges: [...out, ...inner.flatMap((i) => i.edges)],
  };
  const bounds = extent(all.nodes, all.edges);
  const moved = translate(
    { ...all, width: 0, height: 0 },
    -bounds.x,
    -bounds.y,
  );
  return {
    nodes: moved.nodes,
    edges: moved.edges,
    width: round(bounds.w),
    height: round(bounds.h),
  };
}

/** The smallest rectangle around every box, every line and every label. */
function extent(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const seen = (x: number, y: number): void => {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  };
  for (const n of nodes) {
    seen(n.x, n.y);
    seen(n.x + n.w, n.y + n.h);
  }
  for (const e of edges) {
    for (const p of e.points) seen(p.x, p.y);
    if (e.label) {
      seen(e.label.x, e.label.y);
      seen(e.label.x + e.label.w, e.label.y + e.label.h);
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function translate(layout: SubLayout, dx: number, dy: number): SubLayout {
  return {
    width: layout.width,
    height: layout.height,
    nodes: layout.nodes.map((n) => ({
      ...n,
      x: round(n.x + dx),
      y: round(n.y + dy),
    })),
    edges: layout.edges.map((e) => {
      const moved: LayoutEdge = {
        ...e,
        points: e.points.map((p) => ({
          x: round(p.x + dx),
          y: round(p.y + dy),
        })),
      };
      if (e.label)
        moved.label = {
          ...e.label,
          x: round(e.label.x + dx),
          y: round(e.label.y + dy),
        };
      return moved;
    }),
  };
}

/**
 * Moves any label that still lands on another label (or on a box) down until it is clear. The
 * bands are already tall enough for one row per condition, so this only has work to do where a
 * loop or a skipping transition brought a label to the side.
 */
function separateLabels(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
): void {
  const obstacles: Rect[] = nodes.map((n) =>
    n.kind === "scope"
      ? { x: n.x, y: n.y, w: n.w, h: METRICS.scopeHeadH }
      : { x: n.x, y: n.y, w: n.w, h: n.h },
  );
  const placed: Rect[] = [];
  /** Nothing drawn so far reaches below this line, so a label put under it is clear of everything. */
  let clearBelow = obstacles.reduce((low, o) => Math.max(low, o.y + o.h), 0);
  // Labels drawn between two layers keep their row; the ones on the gutters give way.
  const ordered = edges
    .filter((e) => e.label !== undefined)
    .map((e, i) => ({ e, i, side: e.back || e.points.length > 4 ? 1 : 0 }))
    .sort((a, b) => a.side - b.side || a.i - b.i);
  for (const { e } of ordered) {
    const label = e.label as LayoutLabel;
    const hits = (): boolean =>
      placed.some((r) => overlaps(label, r)) ||
      obstacles.some((r) => overlaps(label, r));
    while (hits()) {
      if (label.y + METRICS.labelH + 4 > clearBelow) {
        label.y = round(clearBelow + 4);
        break;
      }
      label.y = round(label.y + METRICS.labelH + 4);
    }
    placed.push(label);
    clearBelow = Math.max(clearBelow, label.y + label.h);
  }
}

/**
 * The drawing of a blueprint. The same blueprint always gives the same numbers; nothing but the
 * blueprint goes in.
 */
export function layoutBlueprint(blueprint: MapBlueprintView): GraphLayout {
  const root = new Builder(blueprint).layout("root", 0, undefined);
  separateLabels(root.nodes, root.edges);
  const bounds = extent(root.nodes, root.edges);
  const moved = translate(root, METRICS.pad - bounds.x, METRICS.pad - bounds.y);
  // Outer scopes first, so the view draws a container under what it holds.
  const nodes = [...moved.nodes].sort((a, b) => a.depth - b.depth);
  return {
    width: round(bounds.w + 2 * METRICS.pad),
    height: round(bounds.h + 2 * METRICS.pad),
    nodes,
    edges: moved.edges,
  };
}

/** The stages and their transitions in reading order: the text alternative to the drawing. */
export function readingOrder(
  blueprint: MapBlueprintView,
): Array<{ stage: MapStageView; scope: MapScopeView }> {
  const scopes = new Map(blueprint.scopes.map((s) => [s.name, s]));
  const stages = new Map(blueprint.stages.map((s) => [s.name, s]));
  const out: Array<{ stage: MapStageView; scope: MapScopeView }> = [];
  const walk = (scopeName: string): void => {
    const scope = scopes.get(scopeName);
    if (!scope) return;
    for (const name of scope.stages) {
      const stage = stages.get(name);
      if (!stage) continue;
      out.push({ stage, scope });
      if (stage.kind === "scope") walk(stage.name);
    }
  };
  walk("root");
  return out;
}
