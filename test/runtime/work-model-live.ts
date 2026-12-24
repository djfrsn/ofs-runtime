/**
 * No starvation, checked on the graph the explorer built: is there a way for the events to go
 * round for ever while one requester waits and is never served?
 *
 * Such a round only counts when it is fair: every holder releases at some point, time passes for
 * every waiter (it ages), and every waiter keeps looking. A set of states in which each can be
 * reached from each (a strongly connected component) holds a fair round exactly when no requester
 * holds units in all of its states, every requester that waits in all of them has aged, and each
 * of those has a state where its look changes nothing. If its look changed something in every
 * state, looking would take it out of the round.
 */
import { idOf } from "./work-model.js";
import { traceTo, type Failure, type Node } from "./work-model-check.js";

/** A limit a waiter gets past: the pass limit, or a bound that comes after it. */
export type Limit = "aged" | "shut" | "late";

/**
 * Whether requester `w` waits in this state with a row that is not silent and is past the last
 * limit there is in these bounds, since time passes for it.
 */
function waitsAged(node: Node, w: number, last: Limit): boolean {
  const row = node.state.rows.find((x) => x.r === w);
  return (
    node.state.requesters[w]?.status === "waiting" &&
    row !== undefined &&
    row[last] &&
    !row.silent
  );
}

/**
 * The strongly connected components of the states in `within` (Tarjan's algorithm, without
 * recursion: a round of the pool can be thousands of states long).
 */
function components(
  nodes: Map<string, Node>,
  within: ReadonlySet<string>,
): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  const next = (key: string): string[] =>
    (nodes.get(key)?.edges ?? []).map((e) => e.to).filter((k) => within.has(k));
  const close = (key: string): void => {
    if (low.get(key) !== index.get(key)) return;
    const component: string[] = [];
    for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
      onStack.delete(top);
      component.push(top);
      if (top === key) break;
    }
    out.push(component);
  };
  for (const root of within) {
    if (index.has(root)) continue;
    const work: { key: string; rest: string[] }[] = [];
    const open = (key: string): void => {
      index.set(key, index.size);
      low.set(key, index.size - 1);
      stack.push(key);
      onStack.add(key);
      work.push({ key, rest: next(key) });
    };
    open(root);
    for (let frame = work.at(-1); frame !== undefined; frame = work.at(-1)) {
      const to = frame.rest.pop();
      if (to === undefined) {
        work.pop();
        const parent = work.at(-1);
        if (parent !== undefined)
          low.set(
            parent.key,
            Math.min(low.get(parent.key) ?? 0, low.get(frame.key) ?? 0),
          );
        close(frame.key);
      } else if (!index.has(to)) open(to);
      else if (onStack.has(to))
        low.set(
          frame.key,
          Math.min(low.get(frame.key) ?? 0, index.get(to) ?? 0),
        );
    }
  }
  return out;
}

/** Whether the states of a component can go round at all. */
function goesRound(nodes: Map<string, Node>, component: string[]): boolean {
  const [only] = component;
  if (component.length > 1 || only === undefined) return component.length > 1;
  return (nodes.get(only)?.edges ?? []).some((e) => e.to === only);
}

/** Whether a round through all states of the component is fair to requester `v`. */
function fairTo(
  nodes: Map<string, Node>,
  component: string[],
  v: number,
  last: Limit,
): boolean {
  const all = component.flatMap((key) => {
    const node = nodes.get(key);
    return node === undefined ? [] : [{ key, node }];
  });
  const status = (node: Node) => node.state.requesters[v]?.status;
  if (all.every(({ node }) => status(node) === "holding")) return false;
  if (!all.every(({ node }) => status(node) === "waiting")) return true;
  if (!all.every(({ node }) => waitsAged(node, v, last))) return false;
  return all.some(({ key, node }) =>
    node.edges.some((e) => e.r === v && e.kind === "look" && e.to === key),
  );
}

/**
 * The first fair round in which a requester waits for ever, as a failure; undefined when none.
 * `last`: the last limit that each waiter of these bounds gets past.
 */
export function starvation(
  nodes: Map<string, Node>,
  last: Limit = "aged",
): Failure | undefined {
  const count = nodes.values().next().value?.state.requesters.length ?? 0;
  for (let w = 0; w < count; w += 1) {
    const within = new Set<string>();
    for (const [key, node] of nodes)
      if (waitsAged(node, w, last)) within.add(key);
    for (const component of components(nodes, within)) {
      if (!goesRound(nodes, component)) continue;
      const fair = Array.from({ length: count }, (_, v) => v).every((v) =>
        fairTo(nodes, component, v, last),
      );
      const [first] = component;
      if (fair && first !== undefined)
        return {
          property: "no starvation",
          detail: `${idOf(w)} waits for ever in a fair round of ${component.length} states`,
          trace: traceTo(nodes, first),
        };
    }
  }
  return undefined;
}
