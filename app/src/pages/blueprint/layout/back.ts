/**
 * Marks every edge that closes a loop, by a walk from the first node that follows the edges in
 * the order they are declared. An edge to a node that is still on the walk's way leads back. A
 * node that nothing leads to is walked from after the rest.
 */
export function markBackEdges<
  N,
  E extends { readonly from: N; readonly to: N; back: boolean },
>(nodes: readonly N[], edges: readonly E[]): void {
  const out = new Map<N, E[]>(nodes.map((n) => [n, []]));
  for (const edge of edges) out.get(edge.from)?.push(edge);
  const state = new Map<N, "open" | "done">();
  interface Frame {
    readonly node: N;
    readonly list: readonly E[];
    next: number;
  }
  const enter = (node: N, stack: Frame[]): void => {
    state.set(node, "open");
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
  for (const node of nodes) if (!state.has(node)) walk(node);
}
