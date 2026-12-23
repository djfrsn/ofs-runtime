/**
 * One scope as a graph while it is laid out: which transitions lead back, how many steps each
 * node is from the start, and the order of the nodes in each row. Carried over from the map of the
 * control room before this one, where it was tested on forty stages.
 */

export interface RankNode {
  /** Its place in the order the factory declares: the last tie-break. */
  readonly index: number;
  readonly isEnd: boolean;
  rank: number;
  /** Its place in its row. */
  order: number;
}

export interface RankEdge<N extends RankNode> {
  readonly from: N;
  readonly to: N;
  back: boolean;
}

function outgoing<N extends RankNode, E extends RankEdge<N>>(
  nodes: readonly N[],
  edges: readonly E[],
): Map<N, E[]> {
  const out = new Map<N, E[]>(nodes.map((n) => [n, []]));
  for (const edge of edges) out.get(edge.from)?.push(edge);
  return out;
}

/**
 * Marks every edge that closes a loop, by a walk from the first node that follows the edges in
 * the order they are declared. An edge to a node that is still on the walk's path leads back.
 * Returns the nodes in the order the walk found them.
 */
export function markBackEdges<N extends RankNode, E extends RankEdge<N>>(
  nodes: readonly N[],
  edges: readonly E[],
): N[] {
  const out = outgoing(nodes, edges);
  const state = new Map<N, "open" | "done">();
  const found: N[] = [];
  interface Frame {
    readonly node: N;
    readonly list: readonly E[];
    next: number;
  }
  const enter = (node: N, stack: Frame[]): void => {
    state.set(node, "open");
    found.push(node);
    stack.push({ node, list: out.get(node) ?? [], next: 0 });
  };
  const walk = (root: N): void => {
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
  // A stage that nothing leads to is still drawn, after the rest.
  for (const node of nodes) if (!state.has(node)) walk(node);
  return found;
}

/** Steps from the start along the edges that lead on (the longest way), with the end last. */
export function rank<N extends RankNode>(
  nodes: readonly N[],
  edges: readonly RankEdge<N>[],
): void {
  const waiting = new Map<N, number>(nodes.map((n) => [n, 0]));
  const out = new Map<N, N[]>(nodes.map((n) => [n, []]));
  for (const node of nodes) node.rank = 0;
  for (const edge of edges) {
    if (edge.back) continue;
    waiting.set(edge.to, (waiting.get(edge.to) ?? 0) + 1);
    out.get(edge.from)?.push(edge.to);
  }
  const queue = nodes.filter((n) => waiting.get(n) === 0);
  // The queue grows while it is read: a node joins when its last edge is counted.
  for (const v of queue) {
    for (const w of out.get(v) ?? []) {
      w.rank = Math.max(w.rank, v.rank + 1);
      const left = (waiting.get(w) ?? 0) - 1;
      waiting.set(w, left);
      if (left === 0) queue.push(w);
    }
  }
  const end = nodes.find((n) => n.isEnd);
  if (end === undefined) return;
  const others = nodes.filter((n) => n !== end).map((n) => n.rank);
  end.rank = others.length > 0 ? Math.max(...others) + 1 : 1;
}

/** The numbers of the rows of a sweep: down from the second, or up from the one before the last. */
function sweep(count: number, down: boolean): number[] {
  const all = [...Array.from({ length: count }).keys()];
  return down ? all.slice(1) : all.slice(0, -1).toReversed();
}

/**
 * The nodes of each row, in order: first as the walk found them, then by four sweeps that put
 * each node at the middle of its neighbours, with the place it had as the tie-break.
 */
export function orderRows<N extends RankNode>(
  nodes: readonly N[],
  found: readonly N[],
  edges: readonly RankEdge<N>[],
): N[][] {
  const before = new Map<N, N[]>(nodes.map((n) => [n, []]));
  const after = new Map<N, N[]>(nodes.map((n) => [n, []]));
  for (const edge of edges) {
    if (edge.back || edge.from === edge.to) continue;
    before.get(edge.to)?.push(edge.from);
    after.get(edge.from)?.push(edge.to);
  }
  const last = Math.max(0, ...nodes.map((n) => n.rank));
  const foundAt = new Map(found.map((v, i) => [v, i]));
  const at = (v: N): number => foundAt.get(v) ?? nodes.length;
  const rows: N[][] = Array.from({ length: last + 1 }, () => []);
  for (const node of nodes) rows[node.rank]?.push(node);
  for (const row of rows)
    row.sort((a, b) => at(a) - at(b) || a.index - b.index);
  const number = (): void => {
    for (const row of rows) row.forEach((v, i) => (v.order = i));
  };
  number();
  for (let pass = 0; pass < 4; pass += 1) {
    const down = pass % 2 === 0;
    for (const r of sweep(rows.length, down)) {
      const keyed = (rows[r] ?? []).map((v, i) => {
        const list = (down ? before : after).get(v) ?? [];
        const sum = list.reduce((total, u) => total + u.order, 0);
        return { v, key: list.length > 0 ? sum / list.length : i, i };
      });
      keyed.sort((a, b) => a.key - b.key || a.i - b.i);
      rows[r] = keyed.map((k) => k.v);
      number();
    }
  }
  return rows;
}
