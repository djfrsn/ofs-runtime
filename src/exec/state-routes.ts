/**
 * Which stages a task can still come to, for the parts of its states it has not been in
 * (`task-states.ts`): a stage that no declared edge leads to any more is left out by the task's
 * route. The edges are those of the factory the task runs under, from the runtime's copy of it.
 */
import type { ExpandedBlueprint, Scope } from "../model/types.js";
import type { TaskStatusValue } from "./events.js";
import { factoryCopy } from "./factory-copy.js";
import type { FactoryState } from "./factory-digest.js";
import { type StageWays, waysOut } from "./stage-ways.js";
import type { Store } from "./store.js";
import type { TaskStates } from "./states-types.js";
import { statesView, type StageTrace } from "./task-states.js";

interface StageRoutes extends StageWays {
  /** The stages inside it a task can start at, for a stage that holds others. */
  start?: string[];
  /** The stage that holds it, when one does. */
  holder?: string;
}

/** The edges of a blueprint without its texts, by stage. */
interface Routes {
  /** The stages a task can start at. */
  start: string[];
  stages: Map<string, StageRoutes>;
}

const targets = (edges: readonly { to: string }[]) => edges.map(({ to }) => to);

function routesOf({ root }: ExpandedBlueprint): Routes {
  const routes: Routes = { start: targets(root.start), stages: new Map() };
  const walk = (scope: Scope, holder?: string): void => {
    for (const stage of Object.values(scope.stages)) {
      routes.stages.set(stage.name, {
        ...waysOut(scope, stage),
        ...(stage.kind === "scope" && { start: targets(stage.scope.start) }),
        ...(holder !== undefined && { holder }),
      });
      if (stage.kind === "scope") walk(stage.scope, stage.name);
    }
  };
  walk(root);
  return routes;
}

/** By the digest of the factory, whose copy never changes: a list of tasks reads each one once. */
const READ = new WeakMap<Store, Map<string, Routes | undefined>>();

function routesFor(store: Store, digest: string): Routes | undefined {
  const known = READ.get(store) ?? new Map<string, Routes | undefined>();
  READ.set(store, known);
  if (!known.has(digest)) {
    const blueprint = factoryCopy(store, digest)?.blueprint;
    known.set(digest, blueprint && routesOf(blueprint));
  }
  return known.get(digest);
}

/**
 * The stages ahead of the task that it has not been in, by the `ways` out of each and without going
 * back to one it has been in; undefined when no such way comes to the end.
 */
function aheadBy(
  routes: Routes,
  trace: StageTrace,
  ways: (stage: StageRoutes) => readonly string[],
): ReadonlySet<string> | undefined {
  const ahead = new Set<string>();
  let ends = false;
  const enter = (name: string): void => {
    const stage = routes.stages.get(name);
    if (stage === undefined || ahead.has(name) || trace.stages.has(name))
      return;
    ahead.add(name);
    if (stage.start === undefined) leave(name);
    else for (const inner of stage.start) enter(inner);
  };
  const leave = (name: string): void => {
    const stage = routes.stages.get(name);
    if (stage === undefined) return;
    for (const to of ways(stage))
      if (to !== "end") enter(to);
      else if (stage.holder === undefined) ends = true;
      else leaveOnce(stage.holder);
  };
  const left = new Set<string>();
  const leaveOnce = (name: string): void => {
    if (left.has(name)) return;
    left.add(name);
    leave(name);
  };
  const at = [...trace.stages.keys()].findLast(
    (name) => trace.stages.get(name) === false,
  );
  const inside = at === undefined ? undefined : routes.stages.get(at);
  const begun = [...trace.stages.keys()].some(
    (name) => routes.stages.get(name)?.holder === at,
  );
  if (trace.next !== undefined) enter(trace.next);
  else if (at === undefined) for (const first of routes.start) enter(first);
  else if (inside?.start !== undefined && !begun)
    for (const first of inside.start) enter(first);
  else leaveOnce(at);
  return ends ? ahead : undefined;
}

/**
 * The stages the task may still come to; undefined when that is any stage, because its declared
 * edges all lead back. An `accept` at a visit limit adds stages and never decides that: whether
 * the limit is reached and what a person then answers is not known here.
 */
const stagesAhead = (
  routes: Routes,
  trace: StageTrace,
): ReadonlySet<string> | undefined =>
  aheadBy(routes, trace, ({ to }) => to) &&
  aheadBy(routes, trace, ({ to, atLimit }) => [...to, ...atLimit]);

/**
 * Whether the task's route leaves out a stage it has not been in. Nothing is left out as far as a
 * task says whose factory cannot be read back. The copy is read at the first question.
 */
function leftOutBy(
  store: Store,
  digest: string | undefined,
  trace: StageTrace,
): (stage: string) => boolean {
  let ahead: { stages: ReadonlySet<string> | undefined } | undefined;
  return (stage) => {
    if (ahead === undefined) {
      const routes =
        digest === undefined ? undefined : routesFor(store, digest);
      ahead = { stages: routes && stagesAhead(routes, trace) };
    }
    return ahead.stages !== undefined && !ahead.stages.has(stage);
  };
}

/** How far a task is in the states recorded for it; undefined when it has none and no mark. */
export function taskStates(
  store: Store,
  status: TaskStatusValue,
  { digest, states = [] }: FactoryState,
  trace: StageTrace,
): TaskStates | undefined {
  return statesView({
    definitions: states,
    trace,
    status,
    leftOut: leftOutBy(store, digest, trace),
  });
}
