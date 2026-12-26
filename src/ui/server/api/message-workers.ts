/**
 * The workers of a task's blueprint, for the read of its messages (`messages.ts`): who can be
 * written to, and what each is doing. The blueprint is the one the task runs under, from the
 * runtime's copy of it; what a worker did is in the log, and the turn that runs now in the record
 * of its runner.
 */
import { isUnattended } from "../../../exec/attended.js";
import type { EventOf } from "../../../exec/events.js";
import { runsCommand } from "../../../documents/stage.js";
import { factoryCopy } from "../../../exec/factory-copy.js";
import {
  factoryState,
  type DigestedFactory,
} from "../../../exec/factory-digest.js";
import type { Store } from "../../../exec/store.js";
import type { RunningTurn } from "../../../exec/times-running.js";
import { isSmallTurn } from "../../../exec/title-log.js";
import {
  type AdapterConfig,
  resolveAdapters,
} from "../../../harness/adapters.js";
import { modelName } from "../../../model/model-name.js";
import type { EffectiveWorker, Scope } from "../../../model/types.js";
import { asCorrected, correctedModels } from "../../../numbers/corrections.js";
import { unattendedWorkers } from "../../../review/attended.js";
import {
  machineRoles,
  mappedHarness,
  workerRole,
} from "../../../review/roles.js";
import type { UiContext } from "../context.js";
import type { TaskWorkerView } from "./messages-types.js";

type TurnEvent = EventOf<"turn.started"> | EventOf<"turn.completed">;

/**
 * The workers that drive a scope or run a stage of it, each once, in the blueprint's order, with
 * the stages its agent works in. One that only drives a scope, or whose stages are all commands,
 * has none.
 */
function stagesByWorker(
  scope: Scope,
  found = new Map<string, string[]>(),
): Map<string, string[]> {
  const stagesOf = (worker: string): string[] => {
    const stages = found.get(worker) ?? [];
    found.set(worker, stages);
    return stages;
  };
  stagesOf(scope.worker);
  for (const [name, stage] of Object.entries(scope.stages))
    if (stage.kind === "scope") stagesByWorker(stage.scope, found);
    else {
      const stages = stagesOf(stage.worker);
      if (!runsCommand(stage)) stages.push(name);
    }
  return found;
}

/** The workers with the agents this machine's roles give them for this task now. */
function mappedWorkers(
  { home }: UiContext,
  store: Store,
  taskId: string,
  validated: DigestedFactory,
  adapters: Record<string, AdapterConfig>,
): Record<string, EffectiveWorker> {
  const config = home.config();
  const roles = machineRoles(config, validated);
  const workers = Object.fromEntries(
    Object.entries(validated.workers).map(([id, worker]) => {
      const mapping = roles[workerRole(worker) ?? ""];
      if (mapping === undefined) return [id, worker];
      const harness = mappedHarness(worker, mapping, adapters);
      return [id, { ...worker, harness }];
    }),
  );
  if (!isUnattended(store, taskId)) return workers;
  const ask = { validated, roles, adapters, env: home.env };
  return unattendedWorkers(ask, { workers })?.workers ?? workers;
}

/** The last turn each worker had for the task's work: no scorer's, and not the one of its title. */
function lastTurns(store: Store, taskId: string): Map<string, TurnEvent> {
  const events = store.eventsOf(taskId, [
    "turn.started",
    "turn.completed",
    "turn.corrected",
  ]);
  const models = correctedModels(events);
  const last = new Map<string, TurnEvent>();
  for (const event of events) {
    if (event.type === "turn.corrected" || event.worker === undefined) continue;
    const { kind } = event.payload;
    if (kind === "judge" || isSmallTurn(kind)) continue;
    last.set(event.worker, asCorrected(event, models));
  }
  return last;
}

/** The agent with this name, where one is named, and whether it takes a message inside a turn. */
const agentOf = (
  adapters: Record<string, AdapterConfig>,
  adapter: string | undefined,
): Pick<TaskWorkerView, "adapter" | "takesMessageInTurn"> =>
  adapter === undefined
    ? { takesMessageInTurn: false }
    : {
        adapter,
        takesMessageInTurn: adapters[adapter]?.capabilities.steering === true,
      };

/** Undefined when the runtime has no copy of the task's blueprint that it can read. */
export function workersOf(
  ctx: UiContext,
  store: Store,
  taskId: string,
  running: RunningTurn | undefined,
): TaskWorkerView[] | undefined {
  const { digest } = factoryState(store, taskId);
  const factory = digest === undefined ? undefined : factoryCopy(store, digest);
  if (factory?.blueprint === undefined) return undefined;
  const { adapters } = resolveAdapters(ctx.home.config().adapters);
  const mapped = mappedWorkers(ctx, store, taskId, factory, adapters);
  const turns = lastTurns(store, taskId);
  return [...stagesByWorker(factory.blueprint.root)].map(([name, stages]) => {
    const turn = turns.get(name);
    const harness = mapped[name]?.harness;
    const model = turn?.model ?? harness?.model ?? "";
    const view: TaskWorkerView = {
      name,
      stages,
      state: "not-started",
      ...agentOf(adapters, turn?.adapter ?? harness?.type),
    };
    if (model !== "") view.model = modelName(model);
    if (turn === undefined) return view;
    if (turn.id === running?.startedEvent) view.state = "working";
    else {
      view.state = "idle";
      view.lastWorkedAt = turn.time;
    }
    return view;
  });
}
