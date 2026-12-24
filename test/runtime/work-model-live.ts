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
function components(within: ReadonlySet<Node>): Node[][] {
  /** What the walk notes of a node it has met. */
  interface Met {
    node: Node;
    index: number;
    low: number;
    onStack: boolean;
    /** The edges still to follow, from the last. */
    rest: number;
  }
  const met = new Map<Node, Met>();
  const stack: Met[] = [];
  const out: Node[][] = [];
  const close = (one: Met): void => {
    if (one.low !== one.index) return;
    const component: Node[] = [];
    for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
      top.onStack = false;
      component.push(top.node);
      if (top === one) break;
    }
    out.push(component);
  };
  for (const root of within) {
    if (met.has(root)) continue;
    const work: Met[] = [];
    const open = (node: Node): void => {
      const index = met.size;
      const rest = node.edges.length;
      const one = { node, index, low: index, onStack: true, rest };
      met.set(node, one);
      stack.push(one);
      work.push(one);
    };
    open(root);
    for (let frame = work.at(-1); frame !== undefined; frame = work.at(-1)) {
      frame.rest -= 1;
      const to = frame.node.edges[frame.rest]?.to;
      if (to === undefined) {
        work.pop();
        const parent = work.at(-1);
        if (parent !== undefined) parent.low = Math.min(parent.low, frame.low);
        close(frame);
        continue;
      }
      if (!within.has(to)) continue;
      const other = met.get(to);
      if (other === undefined) open(to);
      else if (other.onStack) frame.low = Math.min(frame.low, other.index);
    }
  }
  return out;
}

/** Whether the states of a component can go round at all. */
function goesRound(component: Node[]): boolean {
  const [only] = component;
  if (component.length > 1 || only === undefined) return component.length > 1;
  return only.edges.some((e) => e.to === only);
}

/** Whether a round through all states of the component is fair to requester `v`. */
function fairTo(component: Node[], v: number, last: Limit): boolean {
  const status = (node: Node) => node.state.requesters[v]?.status;
  if (component.every((node) => status(node) === "holding")) return false;
  if (!component.every((node) => status(node) === "waiting")) return true;
  if (!component.every((node) => waitsAged(node, v, last))) return false;
  return component.some((node) =>
    node.edges.some((e) => e.r === v && e.kind === "look" && e.to === node),
  );
}

/**
 * The first fair round in which a requester waits for ever, as a failure; undefined when none.
 * `last`: the last limit that each waiter of these bounds gets past.
 */
export function starvation(
  nodes: readonly Node[],
  last: Limit = "aged",
): Failure | undefined {
  const count = nodes[0]?.state.requesters.length ?? 0;
  for (let w = 0; w < count; w += 1) {
    const within = new Set(nodes.filter((node) => waitsAged(node, w, last)));
    for (const component of components(within)) {
      if (!goesRound(component)) continue;
      const fair = Array.from({ length: count }, (_, v) => v).every((v) =>
        fairTo(component, v, last),
      );
      const [first] = component;
      if (fair && first !== undefined)
        return {
          property: "no starvation",
          detail: `${idOf(w)} waits for ever in a fair round of ${component.length} states`,
          trace: traceTo(first),
        };
    }
  }
  return undefined;
}
