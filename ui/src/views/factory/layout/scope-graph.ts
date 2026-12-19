/**
 * The nodes and edges of one scope, built from the blueprint: `start`, a box per stage (a scope
 * stage holds its own scope's drawing, laid out first, innermost first), `end` when a transition
 * leaves the scope, and the transitions in the order the factory declares them.
 */
import type {
  MapBlueprintView,
  MapEdgeView,
  MapScopeView,
  MapStageView,
} from "../../../../../src/ui/server/api-types.ts";
import { clamp, METRICS, round, type SubLayout } from "./geometry.ts";
import { place } from "./place.ts";
import type { ScopeEdge, ScopeNode } from "./ranks.ts";

/**
 * The lines a stage box shows, under its name. A review stage shows that the reviewer is chosen
 * for each task, not the first model of its role mapping: that one reviews no more than any other
 * candidate does (decision 191).
 */
function stageLines(stage: MapStageView): string[] {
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
  return [
    stage.worker,
    stage.reviewers !== undefined
      ? "reviewer chosen per task"
      : `${stage.adapter} · ${stage.model}`,
    marks.join(" · "),
  ];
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

type NewNode = Omit<ScopeNode, "x" | "y" | "rank" | "order" | "index">;

function terminal(id: string, kind: "start" | "end"): NewNode {
  return {
    id,
    kind,
    label: kind,
    lines: [],
    w: METRICS.termW,
    h: METRICS.termH,
  };
}

/** Builds and places every scope of one blueprint. */
export class ScopeBuilder {
  private readonly scopes: Map<string, MapScopeView>;
  private readonly stages: Map<string, MapStageView>;
  private seq = 0;

  constructor(blueprint: MapBlueprintView) {
    this.scopes = new Map(blueprint.scopes.map((s) => [s.name, s]));
    this.stages = new Map(blueprint.stages.map((s) => [s.name, s]));
  }

  layout(scopeName: string, depth: number, parent?: string): SubLayout {
    const scope = this.scopes.get(scopeName);
    const nodes: ScopeNode[] = [];
    const index = new Map<string, ScopeNode>();
    const add = (node: NewNode): ScopeNode => {
      const made = {
        ...node,
        index: nodes.length,
        x: 0,
        y: 0,
        rank: 0,
        order: 0,
      };
      index.set(made.id, made);
      nodes.push(made);
      return made;
    };
    add(terminal(`start:${scopeName}`, "start"));
    for (const name of scope?.stages ?? []) {
      const stage = this.stages.get(name);
      if (stage !== undefined) add(this.stageNode(stage, depth));
    }
    const edges: ScopeEdge[] = [];
    const endId = `end:${scopeName}`;
    const link = (fromId: string, edge: MapEdgeView): void => {
      const from = index.get(fromId);
      if (from === undefined) return;
      const leaves = edge.to === "end";
      const to = leaves
        ? (index.get(endId) ?? add(terminal(endId, "end")))
        : index.get(edge.to);
      // A transition out of the scope is reported by validation; the map simply does not draw it.
      if (to === undefined) return;
      const made: ScopeEdge = { from, to, back: false, seq: this.seq++ };
      if (edge.when !== undefined && edge.when.trim() !== "")
        made.when = edge.when;
      edges.push(made);
    };
    for (const edge of scope?.start ?? []) link(`start:${scopeName}`, edge);
    for (const name of scope?.stages ?? []) {
      for (const edge of this.stages.get(name)?.to ?? []) link(name, edge);
    }
    const where =
      parent === undefined
        ? { scope: scopeName, depth }
        : { scope: scopeName, depth, parent };
    return place(nodes, edges, where);
  }

  private stageNode(stage: MapStageView, depth: number): NewNode {
    const label = stage.displayName ?? stage.name;
    if (stage.kind !== "scope") {
      const lines = stageLines(stage);
      return {
        id: stage.name,
        kind: "leaf",
        stage: stage.name,
        label,
        lines,
        w: nodeWidth(label, lines),
        h: METRICS.nodeH,
      };
    }
    const inner = this.layout(stage.name, depth + 1, stage.name);
    const lines = [
      stage.worker,
      `${stage.adapter} · ${stage.model}`,
      `scope · ${stage.session}`,
    ];
    return {
      id: stage.name,
      kind: "scope",
      stage: stage.name,
      label,
      lines,
      w: round(
        Math.max(inner.width + 2 * METRICS.scopePadX, nodeWidth(label, lines)),
      ),
      h: round(inner.height + METRICS.scopeHeadH + METRICS.scopePadBottom),
      inner,
    };
  }
}
