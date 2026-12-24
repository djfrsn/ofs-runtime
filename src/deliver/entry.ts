/**
 * What a task cannot be steered past (roadmap E6): where a task may be started.
 *
 * The rule (decision 296): a task may not enter at a stage that declares `x-ofs.deliver`,
 * and not at a stage from which a delivering stage can be reached along the blueprint's edges
 * without passing a stage that declares `x-ofs.review` or a stage that carries at least one gate.
 * The entry stage itself counts as such a guard, so entering at the review stage before a
 * delivery is allowed: its review still runs. A gate of the delivering stage is no guard — a
 * completion gate opens after the stage's work, and the delivery is part of that work. Nor is a gate
 * that opens only when an agent asks for it (`x-ofs.openIf: requested`): a stage that asks nothing
 * passes it (D-blocked-5).
 *
 * The walk follows the transitions the executor makes and no others: a stage's own edges, `end`
 * leaving the scope to the holder's edges, and a scope stage's `start` edges on the way **in**.
 * So a stage's review or gate guards what follows the stage, never what is inside it, and
 * leaving a scope does not put its other entries within reach.
 */
import type { EffectiveFactory, Scope, Stage } from "../model/types.js";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import { onlyOnRequest } from "../exec/edge-gate.js";
import { declaresDelivery } from "./doctor.js";
import { programPath, TOOL_ENV } from "./programs.js";
import { rawDeliver, deliverSettings } from "./settings.js";
import { rawReview } from "../review/settings.js";

/** Every stage of the blueprint, nested scopes included, by name. */
function stagesOf(scope: Scope, into: Map<string, Stage>): Map<string, Stage> {
  for (const stage of Object.values(scope.stages)) {
    into.set(stage.name, stage);
    if (stage.kind === "scope") stagesOf(stage.scope, into);
  }
  return into;
}

/** Whether the stage declares a delivery (a malformed value is reported by `ofs validate`). */
function delivers(stage: Stage): boolean {
  try {
    return deliverSettings(rawDeliver(stage.ext), stage.name) !== undefined;
  } catch {
    return false;
  }
}

/** Whether passing the stage puts a review or a person between the entry and a delivery. */
function guards(stage: Stage): boolean {
  if (stage.gates.some((gate) => !onlyOnRequest(gate))) return true;
  const review = rawReview(stage.ext);
  return review !== undefined && review !== null && review !== false;
}

/** The stage whose scope holds `stage`, when it is in a nested one. */
function holderOf(
  stage: Stage,
  scopeOf: ReadonlyMap<string, string>,
  stages: ReadonlyMap<string, Stage>,
): Stage | undefined {
  const wrapper = scopeOf.get(stage.name);
  return wrapper === undefined ? undefined : stages.get(wrapper);
}

/**
 * Where the task goes when `stage`'s own edges are followed: a sibling of that scope, or — for
 * `end` — out of the scope, where the holder's own edges continue. Leaving a scope evaluates the
 * holder's gates, so a holder that guards ends the walk there; the holder's `start` edges are
 * **not** a way on, because a scope that has ended is not entered again.
 */
function after(
  stage: Stage,
  scopeOf: ReadonlyMap<string, string>,
  stages: ReadonlyMap<string, Stage>,
): string[] {
  const out: string[] = [];
  for (const edge of stage.to) {
    if (edge.to !== "end") {
      out.push(edge.to);
      continue;
    }
    const holder = holderOf(stage, scopeOf, stages);
    if (holder !== undefined && !guards(holder))
      out.push(...after(holder, scopeOf, stages));
  }
  return out;
}

/**
 * Where a task at `stage` can go on without a review or a person in between: into a scope stage,
 * through its `start` edges, which its own gates do not guard (a completion gate opens when the
 * scope has ended); and on from the stage itself, unless the stage guards.
 */
function stepsFrom(
  stage: Stage,
  scopeOf: ReadonlyMap<string, string>,
  stages: ReadonlyMap<string, Stage>,
): string[] {
  const inner =
    stage.kind === "scope"
      ? stage.scope.start.map((e) => e.to).filter((t) => t !== "end")
      : [];
  return guards(stage) ? inner : [...inner, ...after(stage, scopeOf, stages)];
}

/** Each stage with the name of the stage whose scope holds it (absent for the root scope). */
function scopeHolders(
  scope: Scope,
  holder: string | undefined,
  into: Map<string, string>,
): Map<string, string> {
  for (const stage of Object.values(scope.stages)) {
    if (holder !== undefined) into.set(stage.name, holder);
    if (stage.kind === "scope") scopeHolders(stage.scope, stage.name, into);
  }
  return into;
}

/**
 * The delivering stage a task started at `entry` would reach without a review or a gate on the
 * way, or undefined when none can be reached that way.
 */
function unguardedDelivery(
  entry: Stage,
  stages: ReadonlyMap<string, Stage>,
  scopeOf: ReadonlyMap<string, string>,
): string | undefined {
  const seen = new Set<string>([entry.name]);
  const queue = stepsFrom(entry, scopeOf, stages);
  while (queue.length > 0) {
    const name = queue.shift();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    const stage = stages.get(name);
    if (stage === undefined) continue;
    // A gate of the delivering stage is no guard: it opens after the stage's work, and the push
    // is part of that work.
    if (delivers(stage)) return name;
    queue.push(...stepsFrom(stage, scopeOf, stages));
  }
  return undefined;
}

/**
 * Why a task may not be started at `entry`, or undefined when it may. The message names the
 * stage, so `ofs run --stage` and `start_task` both say which one was refused.
 */
export function deliveryEntryRefusal(
  factory: EffectiveFactory,
  entry: string,
): string | undefined {
  if (!factory.blueprint) return undefined;
  const stages = stagesOf(factory.blueprint.root, new Map());
  const stage = stages.get(entry);
  if (stage === undefined) return undefined;
  if (delivers(stage)) {
    return `stage ${entry} of ${factory.name} delivers (x-ofs.deliver): a task cannot start there, because the push and the pull request would carry work that no stage of this task produced. Start the task at a stage before it`;
  }
  const scopeOf = scopeHolders(factory.blueprint.root, undefined, new Map());
  const reached = unguardedDelivery(stage, stages, scopeOf);
  if (reached === undefined) return undefined;
  return `stage ${entry} of ${factory.name} reaches the delivering stage ${reached} (x-ofs.deliver) without passing a review stage or a gate: a task cannot start there, because nothing between it and the pull request would be reviewed or approved. Start the task at a stage before the review or the gate that guards ${reached}`;
}

/**
 * Why a task of a factory that declares a delivery cannot be started on this machine: the GitHub
 * CLI is not where the delivery will look for it. Said before the task exists, and not at the
 * delivering stage after every turn before it was paid for. A factory that declares no delivery
 * needs no `gh` (D-one-harness-1).
 */
export function deliveryToolRefusal(
  factory: EffectiveFactory,
  commands: CommandEnvRule,
): string | undefined {
  if (!declaresDelivery(factory)) return undefined;
  if (programPath("gh", buildCommandEnv(commands, TOOL_ENV)) !== undefined)
    return undefined;
  return "this factory delivers a pull request, and the GitHub CLI (gh) is not on the PATH of the commands the runtime runs; install it from cli.github.com and sign it in with: gh auth login (ofs doctor checks both)";
}
