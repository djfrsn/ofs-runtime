/**
 * Acts for the human: answer a gate, cancel a task, retry a failed task. Only the CLI imports
 * this module; the read/start API (`api.ts`) does not, so an agent-facing interface built on
 * that API cannot reach these functions.
 *
 * Each function refuses to run inside an agent session (`OFS_AGENT_SESSION` is set in every
 * agent process the harness starts), so an agent cannot answer its own gate through the CLI
 * either. None of them runs the task: continue it with `continueTask` or a runtime process.
 */
import { answerGate as writeAnswer } from '../exec/gates.js';
import { cancelTask as writeCancel, retryTask as writeRetry } from '../exec/interventions.js';
import { AGENT_SESSION_MARKER } from '../harness/env.js';
import { gateSummary, locateGate, locateTask, taskSummary, type GateSummary, type TaskSummary } from './records.js';
import type { Runtime } from './runtime.js';

export class HumanOnlyError extends Error {
  constructor(action: string) {
    super(
      `refusing to ${action}: this command runs inside an agent session (${AGENT_SESSION_MARKER} is set). ` +
        'Only a person answers gates and cancels or retries tasks, from their own terminal.',
    );
  }
}

/** Throws when an agent session runs this process (the variable in this process or the runtime's environment). */
export function assertHuman(runtime: Runtime, action: string): void {
  const set = (env: NodeJS.ProcessEnv) => {
    const value = env[AGENT_SESSION_MARKER];
    return value !== undefined && value !== '';
  };
  if (set(process.env) || set(runtime.env)) throw new HumanOnlyError(action);
}

export interface HumanActor {
  /** Who acts. Default `human`. */
  by?: string;
  /** Where from. Default `cli`. */
  channel?: string;
}

/** Records the human's answer to an open gate. The task continues on its next run. */
export function answerGate(runtime: Runtime, gateId: string, answer: { choice?: string; text?: string }, who: HumanActor = {}): GateSummary {
  assertHuman(runtime, 'answer a gate');
  const { entry, store } = locateGate(runtime, gateId);
  const input: { choice?: string; text?: string; channel: string } = { channel: who.channel ?? 'cli' };
  if (answer.choice !== undefined) input.choice = answer.choice;
  if (answer.text !== undefined) input.text = answer.text;
  const gate = writeAnswer(store, gateId, input, who.by ?? 'human');
  return gateSummary(entry, gate, store.now());
}

/** Cancels a task that has not finished. */
export function cancelTask(runtime: Runtime, taskId: string, options: HumanActor & { reason?: string } = {}): TaskSummary {
  assertHuman(runtime, 'cancel a task');
  const { entry, store } = locateTask(runtime, taskId);
  writeCancel(store, taskId, { by: options.by ?? 'human', channel: options.channel ?? 'cli', ...(options.reason !== undefined ? { reason: options.reason } : {}) });
  return taskSummary(entry, store.getTask(taskId) ?? locateTask(runtime, taskId).task);
}

/** Makes a failed task runnable again from the step that failed. */
export function retryTask(runtime: Runtime, taskId: string, options: HumanActor & { note?: string } = {}): TaskSummary {
  assertHuman(runtime, 'retry a task');
  const { entry, store } = locateTask(runtime, taskId);
  writeRetry(store, taskId, { by: options.by ?? 'human', channel: options.channel ?? 'cli', ...(options.note !== undefined ? { note: options.note } : {}) });
  return taskSummary(entry, store.getTask(taskId) ?? locateTask(runtime, taskId).task);
}
