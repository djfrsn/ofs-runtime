/**
 * One scope as a graph while it is laid out, and its layers: which transitions are loops, how
 * many steps each node is from `start`, and the order of the nodes inside each layer.
 */
import type { LayoutNodeKind, SubLayout } from "./geometry.ts";

export interface ScopeNode {
  id: string;
  kind: LayoutNodeKind;
  stage?: string;
  label: string;
  lines: string[];
  w: number;
  h: number;
  /** The laid-out contents of a scope stage, still at its own origin. */
  inner?: SubLayout;
  /** Its place in declaration order: the last tie-break. */
  index: number;
  x: number;
  y: number;
  rank: number;
  /** Its place inside its layer. */
  order: number;
}

export interface ScopeEdge {
  from: ScopeNode;
  to: ScopeNode;
  when?: string;
  back: boolean;
  /** Order of creation over the whole blueprint: the tie-break that keeps the layout stable. */
  seq: number;
}

/** Each node's outgoing edges, or the nodes they lead to, in edge order. */
function outgoing(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
): Map<ScopeNode, ScopeEdge[]> {
  const out = new Map<ScopeNode, ScopeEdge[]>(nodes.map((n) => [n, []]));
  for (const edge of edges) out.get(edge.from)?.push(edge);
  return out;
}

interface Frame {
  readonly node: ScopeNode;
  readonly list: readonly ScopeEdge[];
  next: number;
}

/**
 * Marks every edge that closes a loop, by a depth-first walk from `start` that follows the edges
 * in declaration order. An edge whose target is still on the walk's path (or is its own source)
 * goes back; everything else goes forward. Returns the nodes in the order the walk found them.
 */
export function markBackEdges(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
): ScopeNode[] {
  const out = outgoing(nodes, edges);
  const state = new Map<ScopeNode, "open" | "done">();
  const found: ScopeNode[] = [];
  const enter = (node: ScopeNode, stack: Frame[]): void => {
    state.set(node, "open");
    found.push(node);
    stack.push({ node, list: out.get(node) ?? [], next: 0 });
  };
  const walk = (root: ScopeNode): void => {
    const stack: Frame[] = [];
    enter(root, stack);
    for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
      const edge = top.list[top.next];
      if (edge === undefined) {
        state.set(top.node, "done");
        stack.pop();
        continue;
      }
      top.next += 1;
      if (edge.to === top.node || state.get(edge.to) === "open")
        edge.back = true;
      else if (!state.has(edge.to)) enter(edge.to, stack);
    }
  };
  // A stage no transition reaches is reported by validation; it is still drawn, after the rest.
  for (const node of nodes) if (!state.has(node)) walk(node);
  return found;
}

/** Steps from `start` along the forward edges (longest path), with `end` always last. */
export function rank(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
): void {
  const indegree = new Map<ScopeNode, number>(nodes.map((n) => [n, 0]));
  const out = new Map<ScopeNode, ScopeNode[]>(nodes.map((n) => [n, []]));
  for (const node of nodes) node.rank = 0;
  for (const edge of edges) {
    if (edge.back) continue;
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    out.get(edge.from)?.push(edge.to);
  }
  const queue = nodes.filter((n) => indegree.get(n) === 0);
  // The queue grows while it is read: each node joins once its last forward edge is counted.
  for (const v of queue) {
    for (const w of out.get(v) ?? []) {
      w.rank = Math.max(w.rank, v.rank + 1);
      const left = (indegree.get(w) ?? 0) - 1;
      indegree.set(w, left);
      if (left === 0) queue.push(w);
    }
  }
  const end = nodes.find((n) => n.kind === "end");
  if (end === undefined) return;
  const others = nodes.filter((n) => n !== end).map((n) => n.rank);
  end.rank = others.length > 0 ? Math.max(...others) + 1 : 1;
}

/** The forward neighbours of each node: the ones before it, and the ones after it. */
export interface Neighbours {
  readonly before: Map<ScopeNode, ScopeNode[]>;
  readonly after: Map<ScopeNode, ScopeNode[]>;
}

export function neighbours(
  nodes: readonly ScopeNode[],
  edges: readonly ScopeEdge[],
): Neighbours {
  const before = new Map<ScopeNode, ScopeNode[]>(nodes.map((n) => [n, []]));
  const after = new Map<ScopeNode, ScopeNode[]>(nodes.map((n) => [n, []]));
  for (const edge of edges) {
    if (edge.back || edge.from === edge.to) continue;
    before.get(edge.to)?.push(edge.from);
    after.get(edge.from)?.push(edge.to);
  }
  return { before, after };
}

/** The layer numbers of a sweep: down from the second layer, or up from the one before last. */
export function sweep(count: number, down: boolean): number[] {
  const all = [...Array.from({ length: count }).keys()];
  return down ? all.slice(1) : all.slice(0, -1).toReversed();
}

function setOrder(layers: readonly ScopeNode[][]): void {
  for (const layer of layers) layer.forEach((v, i) => (v.order = i));
}

/**
 * The nodes of each layer, ordered: first as the walk found them, then by four sweeps of
 * neighbour averaging, down then up, with the current position as the tie-break.
 */
export function orderLayers(
  nodes: readonly ScopeNode[],
  discovered: readonly ScopeNode[],
  near: Neighbours,
): ScopeNode[][] {
  const maxRank = Math.max(...nodes.map((n) => n.rank));
  const foundAt = new Map(discovered.map((v, i) => [v, i]));
  const at = (v: ScopeNode): number => foundAt.get(v) ?? nodes.length;
  const layers: ScopeNode[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const node of nodes) layers[node.rank]?.push(node);
  for (const layer of layers)
    layer.sort((a, b) => at(a) - at(b) || a.index - b.index);
  setOrder(layers);
  for (let pass = 0; pass < 4; pass += 1) {
    const down = pass % 2 === 0;
    for (const r of sweep(layers.length, down)) {
      const layer = layers[r] ?? [];
      const keyed = layer.map((v, i) => {
        const list = (down ? near.before : near.after).get(v) ?? [];
        const sum = list.reduce((total, u) => total + u.order, 0);
        return { v, key: list.length > 0 ? sum / list.length : i, i };
      });
      keyed.sort((a, b) => a.key - b.key || a.i - b.i);
      layers[r] = keyed.map((k) => k.v);
      setOrder(layers);
    }
  }
  return layers;
}
