/**
 * The assessment of a gate that is about to open (`x-ofs.autonomy`, docs/autonomy.md): the one
 * function the executor calls. It says what the policy would have done; the gate opens whatever
 * the answer, and nothing here can answer it or choose where the task goes.
 */
import { syncedTarget } from "../deliver/state.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type PayloadMap,
} from "../exec/events.js";
import { workEvents } from "../exec/rounds.js";
import type { Store } from "../exec/store.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { PreparedWorkspace } from "../exec/workspace.js";
import type {
  AgentDriver,
  EffectiveFactory,
  EffectiveWorker,
  Gate,
  TurnLimits,
} from "../model/types.js";
import { taskDiff } from "../review/diff.js";
import { judgeVotes, type Votes } from "./judge.js";
import { gatePolicy } from "./policy.js";
import { stepsBeforeJudge } from "./steps.js";

export interface AssessAsk {
  factory: EffectiveFactory;
  store: Store;
  driver: AgentDriver;
  workspace: PreparedWorkspace;
  task: { id: string; request: string };
  gate: Gate;
  /** The gate row that opens, and the visit of its stage. */
  gateId: string;
  visit: number;
  /** The context of the gate's own events. */
  context: EventContext;
  /** The machine's default adapter, which a scorer's model runs on; the built-in one without it. */
  harnessType: string | undefined;
  /** Throws `NoAgentError` when the judge's agent may not work on the task. */
  mayAsk: (worker: EffectiveWorker) => void;
  limits: TurnLimits;
  signal: AbortSignal;
}

/** `autonomy.assessed` of a gate that opens, or undefined when the gate has no policy. */
export async function assessGate(
  ask: AssessAsk,
): Promise<NewEvent | undefined> {
  const { factory, store, gate, task, visit, context } = ask;
  const policy = gatePolicy(factory, gate);
  if (policy === undefined) return undefined;
  const events = workEvents(store, task.id);
  const look = await stepsBeforeJudge(policy, events, () =>
    taskDiff(
      ask.workspace,
      store.paths,
      task.id,
      workspaceRecord(events),
      syncedTarget(events),
    ),
  );
  if (ask.signal.aborted) throw ask.signal.reason;
  const outcome: Votes =
    look.decided === undefined
      ? await judgeVotes({
          store,
          driver: ask.driver,
          taskId: task.id,
          request: task.request,
          policy,
          look,
          harnessType: ask.harnessType,
          mayAsk: ask.mayAsk,
          opening: { gate: gate.name, visit, context },
          limits: ask.limits,
          signal: ask.signal,
        })
      : { result: "person", decided: look.decided, votes: [] };
  const assessed: PayloadMap["autonomy.assessed"] = {
    gateId: ask.gateId,
    gate: gate.name,
    visit,
    mode: "shadow",
    result: outcome.result,
    decided: outcome.decided,
    facts: look.facts,
    votes: outcome.votes,
    judge: policy.scorer?.slug ?? policy.judge,
    policyDigest: policy.digest,
  };
  if (policy.scorer?.model !== undefined) assessed.model = policy.scorer.model;
  if (look.size !== undefined) assessed.diff = look.size;
  return newEvent("autonomy.assessed", assessed, context);
}
