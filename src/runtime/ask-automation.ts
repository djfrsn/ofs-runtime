/**
 * Asking for an automation to run now (`ofs triggers run`, the control room's **Run now** and
 * **Poll now**; docs/execution.md, "Running an automation now"). It only writes the request into
 * the factory's state, with who asked: the runner takes it at its next look, and without a runner
 * it waits for one. It is no person's command alone, as `ofs run` is none; an automation that its
 * file switches off is run for a person only (`askRefusal`).
 */
import type { Actor } from "../exec/actor.js";
import type { AutomationAsk } from "../exec/automation-state.js";
import { criteriaRefusal } from "../exec/criteria.js";
import { readAutomations, type TaskAutomation } from "../load/poll.js";
import type { EffectiveFactory } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import { runtimeProcessAlive } from "./api.js";
import { chooseFactory } from "./choose-factory.js";
import { stageRefusal } from "./entry-stage.js";
import { factoryRef, type FactoryRef, LookupError } from "./records.js";
import type { Runtime } from "./runtime.js";
import { askRefusal, NO_REQUEST, refuseRun } from "./task-starts.js";

export interface AskedToRun {
  factory: FactoryRef;
  automation: string;
  /** What it does: poll once, or start one task with its text as the request. */
  does: "poll" | "task";
  /** The request that waits for the runner. */
  ask: AutomationAsk;
  /** False when one waited already, which was left as it was: the automation runs once for both. */
  kept: boolean;
  /** Whether a runner is on to take it; without one nothing starts until there is. */
  runnerAlive: boolean;
}

/** Why the factory would refuse the task of an automation, which gives no criteria. */
function taskRefusal(
  entry: RegisteredFactory,
  effective: EffectiveFactory,
  { automation, stage, text }: TaskAutomation,
): string | undefined {
  if (text === "") return `${automation}: ${NO_REQUEST}`;
  const refused =
    stage === undefined ? undefined : stageRefusal({ entry, effective }, stage);
  return refused ?? criteriaRefusal(effective, undefined);
}

/** Keeps the request, or refuses it (`LookupError`) when a runner would. */
export async function askToRun(
  runtime: Runtime,
  options: { automation: string; factory?: string | undefined; actor: Actor },
): Promise<AskedToRun> {
  const { automation: name, actor } = options;
  const entry = await chooseFactory(runtime, options.factory);
  const use = await runtime.use(entry);
  const { effective } = use.build;
  let read: ReturnType<typeof readAutomations>;
  try {
    read = readAutomations(effective.loaded.automations);
  } finally {
    await use.done();
  }
  const poll = read.polls.find(({ automation }) => automation === name);
  const task = read.tasks.find(({ automation }) => automation === name);
  const found = poll ?? task;
  if (found === undefined) {
    const names = [...read.polls, ...read.tasks]
      .map(({ automation }) => automation)
      .toSorted();
    throw new LookupError(
      `${name} is no automation of ${entry.name}; ${names.length === 0 ? "it has none" : `it has: ${names.join(", ")}`}`,
    );
  }
  const refusal =
    askRefusal(found, actor) ??
    (task === undefined ? undefined : taskRefusal(entry, effective, task));
  if (refusal !== undefined) throw new LookupError(refusal);
  const store = runtime.store(entry);
  // An agent's request that waits for one switched off meanwhile will not run: it is refused here,
  // as the runner would, so that it does not stand in the way of a person's.
  const waiting = store.automations.asks().find((a) => a.automation === name);
  const stale = waiting && askRefusal(found, waiting.actor);
  if (waiting !== undefined && stale !== undefined)
    refuseRun(
      { runtime, entry, store },
      name,
      { ask: waiting, ...(poll !== undefined && { poll: true }) },
      stale,
    );
  return {
    factory: factoryRef(entry),
    automation: name,
    does: poll === undefined ? "task" : "poll",
    ...store.automations.ask(name, store.now(), actor),
    runnerAlive: runtimeProcessAlive(runtime),
  };
}
