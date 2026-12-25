/**
 * The stages a task goes through from where it is when nothing goes wrong, read from its blueprint.
 * docs/ui/task.md, "The steps ahead", says in words how that is read; this is the rule itself.
 *
 * After each stage the edges are taken as the runtime takes them: the first whose condition holds,
 * else the one without a condition. What a condition reads is known from the log, or is known to be
 * so when nothing goes wrong (a review approves, a delivery delivers), or is not known yet. Where
 * more than one way is left, those that something going wrong takes are put aside: back to work
 * that was done, an answer the factory declares a rework, a target branch that moved. When one way
 * is left it is the next step; otherwise the list ends there. Pure: no store and no clock.
 */
import { DELIVERED_OUTPUT } from "../../../deliver/outputs.js";
import { declaredCancel, declaredRework } from "../../../exec/edge-gate.js";
import {
  conditionHolds,
  type EdgeFacts,
  holds,
} from "../../../exec/edge-output.js";
import { edgeCondition, type EdgeCondition } from "../../../exec/edge-when.js";
import type { BlueprintIndex } from "../../../exec/graph.js";
import type { Phase } from "../../../exec/position.js";
import { delivers } from "../../../exec/run-to-stop.js";
import { edgeTargetMoved } from "../../../exec/target-round.js";
import { isString } from "../../../load/json.js";
import type { Edge, Json } from "../../../model/types.js";
import { rawReview, reviewSettings } from "../../../review/settings.js";
import type { StepAheadView, StepsEndView } from "./steps-ahead-types.js";

/** Where a task is, and what its log says of the way there. */
export interface Standing {
  graph: BlueprintIndex;
  facts: EdgeFacts;
  phase: Phase;
  /** The scopes the task is in, the root first. */
  scopes: readonly string[];
  /** The stages the task started, in log order. */
  started: readonly string[];
}

export interface Ahead {
  steps: StepAheadView[];
  ends: StepsEndView;
}

const END = "end";

/**
 * Whether a condition can be read: `fact` when the log holds what it reads, `none` when nothing
 * will be there to read, `open` when that is still to come.
 */
type Readable = (condition: EdgeCondition, stage: string) => Read;
type Read = "fact" | "none" | "open";

/** A choice between edges: where they leave from, and what is known there. */
interface Choice {
  edges: readonly Edge[];
  /** The stage the edges leave; absent for the start of a scope. */
  from: string | undefined;
  /** The stages on the way to here, `from` last. */
  route: readonly string[];
  readable: Readable;
}

/** Where a choice leads when nothing goes wrong, or the ways that are left when that is not settled. */
type Settled = { to: string } | { between: string[] };

/** The way a task came, without its rounds: a stage that is entered again ends what came after it. */
function onRoute(route: readonly string[], stage: string): string[] {
  const at = route.indexOf(stage);
  return [...(at === -1 ? route : route.slice(0, at)), stage];
}

class StepsWalk {
  private readonly steps: StepAheadView[] = [];
  private readonly graph: BlueprintIndex;
  private readonly facts: EdgeFacts;
  private readonly phase: Phase;
  /** The stages whose results are still to come, so what the log holds of them is out of date. */
  private readonly toCome: Set<string>;
  private route: string[] = [];

  constructor({ graph, facts, phase, scopes, started }: Standing) {
    this.graph = graph;
    this.facts = facts;
    this.phase = phase;
    this.toCome = new Set(scopes);
    for (const stage of started)
      if (graph.hasStage(stage)) this.route = onRoute(this.route, stage);
  }

  /** The steps from the task's position on. */
  ahead(scope: string): Ahead {
    const { phase } = this;
    let ends: StepsEndView;
    if (phase.kind === "done") ends = { kind: "end" };
    else if (phase.kind === "wait" && phase.limit !== undefined)
      ends = { kind: "person" };
    else if (phase.kind === "enter")
      ends = this.enter(phase.stage, phase.path ?? []);
    else {
      const stage = phase.kind === "edges" ? phase.from : phase.stage;
      ends = stage === undefined ? this.start(scope) : this.leave(stage);
    }
    return { steps: this.steps, ends };
  }

  private start(scope: string): StepsEndView {
    const { start } = this.graph.scope(scope);
    const holder = this.graph.hasStage(scope) ? scope : undefined;
    return this.follow(start, undefined, holder);
  }

  private leave(stage: string): StepsEndView {
    const holder = this.graph.pathTo(stage).at(-2);
    return this.follow(this.graph.stage(stage).to, stage, holder);
  }

  private follow(
    edges: readonly Edge[],
    from: string | undefined,
    holder: string | undefined,
  ): StepsEndView {
    const settled = this.settle({
      edges,
      from,
      route: this.route,
      readable: (condition, stage) => this.readable(condition, stage),
    });
    if ("between" in settled) return this.choice(from, settled.between);
    if (settled.to !== END) return this.enter(settled.to, []);
    // The end of a nested scope ends the stage that holds it.
    return holder === undefined ? { kind: "end" } : this.leave(holder);
  }

  private choice(from: string | undefined, between: string[]): StepsEndView {
    const after = from ?? this.steps.at(-1)?.stage;
    return after === undefined
      ? { kind: "choice", between }
      : { kind: "choice", after, between };
  }

  private enter(name: string, path: readonly string[]): StepsEndView {
    const stage = this.graph.stage(name);
    const within = this.graph.pathTo(name).slice(0, -1);
    // The way comes round to where it was: it would be listed for ever.
    if (this.steps.some((step) => step.stage === name))
      return this.choice(this.steps.at(-1)?.stage, [name]);
    this.route = onRoute(this.route, name);
    this.toCome.add(name);
    if (stage.kind === "leaf") {
      this.steps.push({ stage: name, ...(within.length > 0 && { within }) });
      return this.leave(name);
    }
    const [next, ...rest] = path;
    return next === undefined
      ? this.start(stage.scope.name)
      : this.enter(next, rest);
  }

  /** What is known, where the task is, of the value a condition reads of `stage`. */
  private readable(condition: EdgeCondition, stage: string): Read {
    if (this.toCome.has(stage)) return "open";
    const { phase, facts } = this;
    if (phase.kind === "edges" || phase.kind === "enter") return "fact";
    if (phase.kind === "done" || phase.stage !== stage) return "fact";
    // The stage the task is in: its outputs are accepted once its gates are asked.
    if (condition.gate !== undefined)
      return facts.gates.get(stage)?.has(condition.gate) ? "fact" : "open";
    const accepted =
      phase.kind === "gates" ||
      (phase.kind === "wait" && phase.mode === "completion");
    return accepted ? "fact" : "open";
  }

  /** Whether the condition holds when nothing goes wrong; undefined when that cannot be told. */
  private truth(
    condition: EdgeCondition,
    from: string,
    readable: Readable,
  ): boolean | undefined {
    const stage = condition.of ?? from;
    const read = readable(condition, stage);
    if (read === "fact") return conditionHolds(condition, from, this.facts);
    if (read === "none" || !this.graph.hasStage(stage)) return false;
    const { ext, gates } = this.graph.stage(stage);
    if (condition.gate !== undefined) {
      const { gate } = condition;
      const answers: (Json | undefined)[] = condition.in ?? [condition.equals];
      const declared = gates.some(({ name }) => name === gate);
      const wrong = answers.every(
        (answer) =>
          isString(answer) &&
          (declaredRework(this.graph.stage(stage), gate, answer) ||
            declaredCancel(this.graph.stage(stage), gate, answer)),
      );
      return declared && !wrong ? undefined : false;
    }
    const review = reviewSettings(rawReview(ext), `stage ${stage}`);
    if (review !== undefined && condition.output === "verdict")
      return holds(condition, "approved") && !condition.workUnchanged;
    // A delivery writes this output only when there was nothing to deliver.
    if (
      delivers(this.graph.stage(stage)) &&
      condition.output === DELIVERED_OUTPUT
    )
      return false;
    return undefined;
  }

  /** The edges that can still be taken, in order: none after one that is certainly taken. */
  private possible({ edges, from = "", readable }: Choice): Edge[] {
    const conditional = edges.some((edge) => edgeCondition(edge) !== undefined);
    // Without a condition a worker chooses among all of them.
    if (!conditional) return [...edges];
    const out: Edge[] = [];
    for (const edge of edges) {
      const condition = edgeCondition(edge);
      if (condition === undefined) continue;
      const truth = this.truth(condition, from, readable);
      if (truth !== false) out.push(edge);
      if (truth === true) return out;
    }
    const other = edges.find((edge) => edgeCondition(edge) === undefined);
    return other === undefined ? out : [...out, other];
  }

  private settle(choice: Choice): Settled {
    const possible = this.possible(choice);
    const [only, ...others] = new Set(possible.map(({ to }) => to));
    if (only !== undefined && others.length === 0) return { to: only };
    const { from, route } = choice;
    const forward = possible.filter(
      (edge) =>
        !edgeTargetMoved(edge) &&
        edge.to !== from &&
        !this.comesBack(edge.to, from),
    );
    const on = new Set(
      forward.map(({ to }) => to).filter((to) => !route.includes(to)),
    );
    const [next, ...more] = on;
    if (next !== undefined && more.length === 0) {
      const back = forward.some(({ to }) => route.includes(to));
      if (!back || this.isOnward(choice, next)) return { to: next };
    }
    // With no way possible the runtime would stop the task: all of them are named.
    const some = possible.length > 0 ? possible : choice.edges;
    const left = forward.length > 0 ? forward : some;
    return { between: [...new Set(left.map(({ to }) => to))] };
  }

  /** Whether every way from `stage` on comes to `from` again: it is a detour and no way on. */
  private comesBack(stage: string, from: string | undefined): boolean {
    if (stage === END || from === undefined) return false;
    return !this.reaches(stage, END, from);
  }

  /** Whether a way within the scope leads from `stage` to `target` without passing `without`. */
  private reaches(stage: string, target: string, without: string): boolean {
    const seen = new Set([stage, without]);
    const left = [stage];
    for (let at = left.pop(); at !== undefined; at = left.pop())
      for (const { to } of this.graph.stage(at).to) {
        if (to === target) return true;
        if (to === END || seen.has(to)) continue;
        seen.add(to);
        left.push(to);
      }
    return false;
  }

  /**
   * Whether `next` is the way on where the other ways lead back to work that was done. It is after
   * a stage of the usual way. It may not be after a stage that is itself a repair, where going back
   * is the good end and the way on is giving up: a stage the task came to by a choice that is not
   * settled counts as one, unless its way on is one that choice had without it.
   */
  private isOnward({ from, route }: Choice, next: string): boolean {
    if (from === undefined) return true;
    const at = route.lastIndexOf(from) - 1;
    const before = route[at];
    if (before === undefined) return true;
    if (!this.graph.siblingsOf(from).includes(before)) return true;
    const way = route.slice(0, at + 1);
    const usual = this.settle({
      edges: this.graph.stage(before).to,
      from: before,
      route: way,
      readable: (_, stage) => (way.includes(stage) ? "open" : "none"),
    });
    if ("to" in usual && usual.to === from) return true;
    return next !== END && this.reaches(before, next, from);
  }
}

/** The stages ahead of a task, and how the list of them ends. */
export function stepsAhead(standing: Standing): Ahead {
  return new StepsWalk(standing).ahead(standing.scopes.at(-1) ?? "root");
}
