/**
 * Compact, agent-facing shapes of the runtime API's records. Long texts are cut so a tool result
 * stays small; every gate carries the command the human runs and the statement that the agent
 * must not run it.
 */
import type { GateSummary, TaskDetail, TaskSummary } from "../runtime/api.js";
import type { Json } from "../model/types.js";

/** Said with every open gate. */
export const HUMAN_ONLY_NOTE =
  "Only the human answers a gate, by running the command in their own terminal. Do not run it yourself, " +
  "do not answer on their behalf, and do not treat your own judgment as their answer: show them the question, " +
  "what was presented, the allowed answers and the command.";

/** Cuts a text to `max` characters (marking the cut). */
export function cut(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** A JSON value with every string cut to `max` characters and at most `maxItems` array items. */
export function bounded(value: Json, max = 1500, maxItems = 50): Json {
  if (typeof value === "string") return cut(value, max);
  if (Array.isArray(value)) {
    const items = value
      .slice(0, maxItems)
      .map((v) => bounded(v, max, maxItems));
    if (value.length > maxItems)
      items.push(`… ${value.length - maxItems} more items`);
    return items;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value))
      out[k] = bounded(v, max, maxItems);
    return out;
  }
  return value;
}

export interface AgentGate {
  gateId: string;
  factory: string;
  taskId: string;
  stage: string;
  gate: string;
  question: string;
  presented: string;
  /** Allowed answers, or a description of the free-text answer the gate expects. */
  allowedAnswers: string[] | { freeText: string };
  ageSeconds: number;
  openedAt: string;
  /** The commands the human runs, one per allowed answer. */
  humanRunsOneOf: string[];
  note: string;
}

export function agentGate(gate: GateSummary): AgentGate {
  return {
    gateId: gate.id,
    factory: gate.factory.name,
    taskId: gate.taskId,
    stage: gate.stage,
    gate: gate.gate,
    question: cut(gate.question, 2000),
    presented: cut(gate.presented, 4000),
    allowedAnswers:
      gate.answers && gate.answers.length > 0
        ? gate.answers
        : { freeText: cut(gate.expectedOutputs, 500) },
    ageSeconds: gate.ageSeconds,
    openedAt: gate.openedAt,
    humanRunsOneOf: gate.answerCommands,
    note: HUMAN_ONLY_NOTE,
  };
}

export interface AgentTask {
  taskId: string;
  factory: string;
  status: TaskSummary["status"];
  request: string;
  createdAt: string;
  updatedAt: string;
  entryStage?: string;
  failureReason?: string;
}

export function agentTask(task: TaskSummary, requestMax = 300): AgentTask {
  const out: AgentTask = {
    taskId: task.id,
    factory: task.factory.name,
    status: task.status,
    request: cut(task.request, requestMax),
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
  if (task.entryStage !== undefined) out.entryStage = task.entryStage;
  if (task.failureReason !== undefined)
    out.failureReason = cut(task.failureReason, 2000);
  return out;
}

/** What `status` means, in one sentence, for the agent to relay. */
export function statusMeaning(status: TaskSummary["status"]): string {
  switch (status) {
    case "queued":
      return "Waiting for a runtime process (`ofs start`) to pick it up.";
    case "running":
      return "A runtime process is working on it.";
    case "waiting_gate":
      return "Stopped at a gate: it waits for the human to answer in their terminal.";
    case "completed":
      return "Finished.";
    case "failed":
      return "Failed; the human decides whether to retry it from their terminal.";
    case "cancelled":
      return "Cancelled by the human.";
  }
}

export function agentTaskDetail(task: TaskDetail): Record<string, unknown> {
  const outputs: Record<string, { visit: number; outputs: Json }> = {};
  for (const [stage, o] of Object.entries(task.outputs))
    outputs[stage] = { visit: o.visit, outputs: bounded(o.outputs) };
  const answered = task.gates
    .filter((g) => g.status === "answered")
    .map((g) => ({
      gateId: g.id,
      stage: g.stage,
      gate: g.gate,
      ...(g.choice !== undefined ? { choice: g.choice } : {}),
      ...(g.answeredBy !== undefined ? { answeredBy: g.answeredBy } : {}),
    }));
  return {
    ...agentTask(task, 2000),
    meaning: statusMeaning(task.status),
    position: task.position,
    openGate:
      task.openGates.length > 0
        ? agentGate(task.openGates[0] as GateSummary)
        : null,
    ...(task.openGates.length > 1
      ? { moreOpenGates: task.openGates.slice(1).map(agentGate) }
      : {}),
    answeredGates: answered,
    outputs,
    visits: task.visits,
    ...(task.result !== undefined ? { result: bounded(task.result) } : {}),
    ...(task.costUsd !== undefined ? { costUsd: task.costUsd } : {}),
    workspace: task.workspace,
  };
}
