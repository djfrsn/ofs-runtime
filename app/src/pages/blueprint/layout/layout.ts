/**
 * The drawing of a blueprint: a function from the blueprint the server sends to boxes and lines.
 * Nothing else goes in (no measuring, no clock, no chance), so the same blueprint is drawn the
 * same way each time.
 *
 * Each scope is laid out by itself, the innermost first (`place.ts`), and a scope stage is then a
 * card that holds the whole drawing of its scope. A gate stands after its stage, as a box of its
 * own, and the stage's transitions leave from the last of its gates: a task passes the gates
 * before it moves on.
 */
import {
  type DrawnEdge,
  type DrawnNode,
  gateWidth,
  type Drawing,
  METRICS,
  type NodeKind,
  type Point,
  round,
} from "./geometry.ts";
import { stageName } from "../../../kit/stage-words.ts";
import { type PlaceEdge, type PlaceNode, placeScope } from "./place.ts";

/** What the drawing needs of a blueprint: the server's map of one has all of it. */
interface PlanEdge {
  readonly to: string;
  readonly when?: string | undefined;
}

interface PlanStage {
  readonly name: string;
  readonly displayName?: string | undefined;
  readonly scope: string;
  readonly kind: "leaf" | "scope";
  readonly gates: readonly { readonly name: string }[];
  readonly to: readonly PlanEdge[];
}

interface PlanScope {
  readonly name: string;
  readonly start: readonly PlanEdge[];
  readonly stages: readonly string[];
}

export interface Plan {
  readonly scopes: readonly PlanScope[];
  readonly stages: readonly PlanStage[];
}

interface Laid {
  readonly nodes: DrawnNode[];
  readonly edges: DrawnEdge[];
}

interface Extent {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

interface Node extends PlaceNode {
  readonly kind: NodeKind;
  readonly stage?: string | undefined;
  readonly gate?: string | undefined;
  readonly label: string;
  /** What a scope stage holds, in its own coordinates, and where its card begins there. */
  readonly inner?: Laid & { readonly dx: number; readonly minY: number };
}

interface Edge extends PlaceEdge {
  readonly from: Node;
  readonly to: Node;
  readonly drawn: Omit<DrawnEdge, "points" | "back" | "from" | "to">;
}

function extentOf({ nodes, edges }: Laid): Extent {
  const xs = [
    ...nodes.flatMap((n) => [n.x, n.x + n.w]),
    ...edges.flatMap((e) => e.points.map((p) => p.x)),
  ];
  const ys = [
    ...nodes.flatMap((n) => [n.y, n.y + n.h]),
    ...edges.flatMap((e) => e.points.map((p) => p.y)),
  ];
  return {
    minX: Math.min(0, ...xs),
    minY: Math.min(...ys),
    maxX: Math.max(0, ...xs),
    maxY: Math.max(...ys),
  };
}

function moved(laid: Laid, dx: number, dy: number): Laid {
  const point = (p: Point): Point => ({
    x: round(p.x + dx),
    y: round(p.y + dy),
  });
  return {
    nodes: laid.nodes.map((n) => ({ ...n, ...point(n) })),
    edges: laid.edges.map((e) => ({ ...e, points: e.points.map(point) })),
  };
}

const startId = (scope: string) => `start:${scope}`;
const endId = (scope: string) => `end:${scope}`;
/** The blueprint's own Start is the wide box with two lines; every other Start and End is narrow. */
function terminalSize(kind: "start" | "end", nested: boolean) {
  const { startW, startH, endW, nodeH } = METRICS;
  return kind === "start" && !nested
    ? { w: startW, h: startH }
    : { w: endW, h: nodeH };
}

export const stageId = (stage: string) => `stage:${stage}`;
export const gateId = (stage: string, gate: string) => `gate:${stage}/${gate}`;
/** The id of the transition that is number `index` of `source`: a stage, or `start`. */
export const transitionId = (scope: string, source: string, index: number) =>
  `${scope}:${source}:${index}`;

class Builder {
  private readonly scopes: Map<string, PlanScope>;
  private readonly stages: Map<string, PlanStage>;

  constructor(blueprint: Plan) {
    this.scopes = new Map(blueprint.scopes.map((s) => [s.name, s]));
    this.stages = new Map(blueprint.stages.map((s) => [s.name, s]));
  }

  /** One scope, in its own coordinates: its entry is at x 0. */
  scope(name: string, depth: number): Laid {
    const scope = this.scopes.get(name);
    const nested = depth > 0;
    const nodes: Node[] = [];
    const byId = new Map<string, Node>();
    const add = (
      node: Omit<Node, "index" | "rank" | "order" | "x" | "y" | "isEnd">,
    ): Node => {
      const made: Node = {
        ...node,
        isEnd: node.kind === "end",
        index: nodes.length,
        rank: 0,
        order: 0,
        x: 0,
        y: 0,
      };
      nodes.push(made);
      byId.set(made.id, made);
      return made;
    };
    const terminal = (kind: "start" | "end"): Node =>
      add({
        id: kind === "start" ? startId(name) : endId(name),
        kind,
        label: kind === "start" ? "Start" : "End",
        port: false,
        ...terminalSize(kind, nested),
      });

    const edges: Edge[] = [];
    const link = (from: Node, to: Node, drawn: Edge["drawn"]): void => {
      edges.push({ from, to, back: false, points: [], drawn });
    };
    const start = terminal("start");
    /** Where the transitions of each stage leave: the stage, or the last of its gates. */
    const tails = new Map<string, Node>();
    for (const inScope of scope?.stages ?? []) {
      const stage = this.stages.get(inScope);
      if (stage === undefined) continue;
      let tail = add(this.stageNode(stage, depth));
      for (const gate of stage.gates) {
        const id = gateId(stage.name, gate.name);
        const node = add({
          id,
          kind: "gate",
          stage: stage.name,
          gate: gate.name,
          label: gate.name,
          port: false,
          w: gateWidth(gate.name),
          h: METRICS.gateH,
        });
        link(tail, node, {
          id: `link:${id}`,
          kind: "link",
          scope: name,
          source: stage.name,
          target: gate.name,
          index: 0,
        });
        tail = node;
      }
      tails.set(stage.name, tail);
    }
    const transitions = (
      from: Node,
      source: string,
      list: readonly PlanEdge[],
    ): void => {
      list.forEach((edge, index) => {
        const to =
          edge.to === "end"
            ? (byId.get(endId(name)) ?? terminal("end"))
            : byId.get(stageId(edge.to));
        // A transition out of the scope is reported by validation, and not drawn.
        if (to === undefined) return;
        const when = edge.when?.trim();
        link(from, to, {
          id: transitionId(name, source, index),
          kind: "transition",
          scope: name,
          source,
          target: edge.to,
          index,
          when: when === "" ? undefined : when,
        });
      });
    };
    transitions(start, "start", scope?.start ?? []);
    for (const inScope of scope?.stages ?? []) {
      const tail = tails.get(inScope);
      const stage = this.stages.get(inScope);
      if (tail !== undefined && stage !== undefined)
        transitions(tail, inScope, stage.to);
    }

    placeScope(nodes, edges);
    const own: Laid = {
      nodes: nodes.map((n) => ({
        id: n.id,
        kind: n.kind,
        scope: name,
        depth,
        stage: n.stage,
        gate: n.gate,
        port: n.port,
        label: n.label,
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
      })),
      edges: edges.map((e) => ({
        ...e.drawn,
        from: e.from.id,
        to: e.to.id,
        back: e.back || e.to.rank <= e.from.rank,
        points: e.points,
      })),
    };
    const held = nodes.flatMap((n) =>
      n.inner === undefined
        ? []
        : [moved(n.inner, n.x + n.inner.dx, n.y - n.inner.minY)],
    );
    return {
      nodes: [...own.nodes, ...held.flatMap((h) => h.nodes)],
      edges: [...own.edges, ...held.flatMap((h) => h.edges)],
    };
  }

  private stageNode(
    stage: PlanStage,
    depth: number,
  ): Omit<Node, "index" | "rank" | "order" | "x" | "y" | "isEnd"> {
    const base = {
      id: stageId(stage.name),
      stage: stage.name,
      label: stage.displayName ?? stageName(stage.name),
      port: false,
    };
    if (stage.kind !== "scope")
      return { ...base, kind: "stage", w: METRICS.nodeW, h: METRICS.nodeH };
    const inner = this.scope(stage.name, depth + 1);
    const { minX, minY, maxX, maxY } = extentOf(inner);
    // The entry of the scope is at the middle of its card, so a line that comes down to the
    // card goes on inside it.
    const half = Math.max(
      Math.max(-minX, maxX, METRICS.nodeW / 2) + METRICS.scopeSide,
      labelWidth(base.label),
    );
    return {
      ...base,
      kind: "scope",
      w: 2 * half,
      h: maxY - minY + METRICS.portRise + METRICS.scopeFoot,
      inner: { ...inner, dx: half, minY: minY - METRICS.portRise },
    };
  }
}

/**
 * How far a scope's card must reach from its middle so that the name on its upper edge ends
 * before the line that comes down to the card: the icon, the name in the fixed-width face,
 * "· 12 nested stages" and the arrow, with the room beside them. Counted, never measured.
 */
const labelWidth = (label: string) => Math.round(192 + 7.25 * label.length);

/** The drawing of a blueprint. */
export function layoutBlueprint(blueprint: Plan): Drawing {
  const root = new Builder(blueprint).scope("root", 0);
  const { minX, minY, maxX, maxY } = extentOf(root);
  const { around } = METRICS;
  const { nodes, edges } = moved(root, around - minX, around - minY);
  return {
    width: round(maxX - minX + 2 * around),
    height: round(maxY - minY + 2 * around),
    // A scope before what it holds, so that its card is drawn under it.
    nodes: nodes.toSorted((a, b) => a.depth - b.depth),
    edges,
  };
}
