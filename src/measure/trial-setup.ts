import { basename } from "node:path";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import { execStep, setupFailureReason } from "../exec/finally-run.js";
import { finallyEnv, setupSteps, stepFolder } from "../exec/finally-steps.js";
import { rootRunId } from "../exec/ids.js";
import type { Store } from "../exec/store.js";
import { isObject } from "../load/json.js";
import type { EffectiveFactory } from "../model/types.js";
import type { StartingRef } from "./suite.js";
import type { TrialWorkspace } from "./trial-workspace.js";

/**
 * The factory's `x-ofs.setup` in a copy of a benchmark trial: before the agent starts, and again in
 * the copy its change is graded in. The trial runs the steps itself and not through the executor,
 * for the second copy belongs to no stage, and the time is kept apart from the agent's.
 */

/** The setup in one copy, as the trial's record has it. */
export interface TrialSetup {
  /** How long its steps took together; absent when none ran. */
  durationMs?: number;
  /** Why no step ran. */
  notRun?: string;
  /**
   * Steps that failed and were passed over: the task does not start from every repository of the
   * factory, and a step may need one that is not there.
   */
  passedOver?: { step: string; reason: string }[];
}

interface SetupRun {
  setup: TrialSetup;
  /** Why the setup did not succeed. */
  failed?: string;
  /** Each step with the output it wrote. */
  output: string[];
}

export interface SetupAsk {
  store: Store;
  taskId: string;
  /** The factory as it is declared, its setup included. */
  factory: EffectiveFactory;
  refs: readonly StartingRef[];
  commands?: CommandEnvRule | undefined;
  /** Names of steps that failed in the agent's copy and were passed over there. */
  excused?: readonly string[] | undefined;
  /** What the runtime sets for every command of a trial. */
  env?: NodeJS.ProcessEnv | undefined;
}

/** The factory without its setup: the trial has run it when the executor starts. */
export function withoutSetup(factory: EffectiveFactory): EffectiveFactory {
  const own = factory.blueprint?.ext["x-ofs"];
  if (factory.blueprint === undefined || !isObject(own)) return factory;
  const { setup: _ran, ...rest } = own;
  return {
    ...factory,
    blueprint: {
      ...factory.blueprint,
      ext: { ...factory.blueprint.ext, "x-ofs": rest },
    },
  };
}

/** Whether the copy lacks a repository of the factory that a real task's workspace holds. */
export function isPartial(ask: Pick<SetupAsk, "factory" | "refs">): boolean {
  const held = new Set(ask.refs.map((ref) => ref.key.toLowerCase()));
  return ask.factory.repositories.some(
    ({ owner, name, deferred }) =>
      deferred !== true && !held.has(`${owner}/${name}`.toLowerCase()),
  );
}

/**
 * The folder in the copy of the factory's one repository, where a real task's steps start. None
 * with several, and none in a copy without it: the steps then start in the copy's own folder.
 */
function stepsIn(
  factory: EffectiveFactory,
  { repos }: TrialWorkspace,
): string | undefined {
  const [own, ...others] = factory.repositories.filter(
    ({ deferred }) => deferred !== true,
  );
  if (own === undefined || others.length > 0) return undefined;
  const key = `${own.owner}/${own.name}`.toLowerCase();
  const held = repos.find(({ ref }) => ref.key.toLowerCase() === key);
  return held === undefined ? undefined : basename(held.dir);
}

/**
 * Runs the steps in the copy `workspace`, and stops at the first that does not succeed. In a copy without some repository of the factory a step that fails before the agent starts is
 * passed over, and so is the same step in the second copy.
 */
export async function runTrialSetup(
  ask: SetupAsk,
  copy: PayloadMap["bench.setup.ran"]["copy"],
  workspace: TrialWorkspace,
): Promise<SetupRun> {
  const steps = setupSteps(ask.factory);
  if (steps.length === 0)
    return { setup: { notRun: "the factory declares no setup" }, output: [] };
  const mayFail = (name: string): boolean =>
    copy === "agent" ? isPartial(ask) : ask.excused?.includes(name) === true;
  const passedOver: NonNullable<TrialSetup["passedOver"]> = [];
  const { store, taskId } = ask;
  const repo = stepsIn(ask.factory, workspace);
  const run: SetupRun = { setup: { durationMs: 0 }, output: [] };
  let durationMs = 0;
  for (const step of steps) {
    const own = finallyEnv(step, {
      taskId,
      branch: "",
      target: "",
      end: "running",
      reason: "",
      outputs: {},
    });
    const env = buildCommandEnv(ask.commands, { ...ask.env, ...own });
    const dir = stepFolder(workspace.dir, repo, step.cwd);
    const ran = await execStep({ store, step, dir, env });
    durationMs += ran.durationMs;
    const { exitCode, timedOut, output } = ran.result;
    const payload: PayloadMap["bench.setup.ran"] = {
      copy,
      step: step.name,
      command: step.command,
      result: ran.outcome,
      exitCode,
      timedOut,
      durationMs: ran.durationMs,
      output: ran.output,
    };
    if (ran.reason !== undefined) payload.reason = ran.reason;
    store.append(taskId, [newEvent("bench.setup.ran", payload)], {
      runId: rootRunId(taskId),
    });
    run.output.push(`## Setup step ${step.name}: ${ran.outcome}\n\n${output}`);
    if (ran.outcome === "success") continue;
    const reason = setupFailureReason(step, ran);
    if (!mayFail(step.name)) {
      run.failed = reason;
      break;
    }
    passedOver.push({ step: step.name, reason });
  }
  run.setup.durationMs = durationMs;
  if (passedOver.length > 0) run.setup.passedOver = passedOver;
  return run;
}
