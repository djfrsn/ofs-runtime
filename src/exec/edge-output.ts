/**
 * Edges decided by a stage's output or by a gate's answer (`x-ofs.when` on an edge): the runtime
 * follows the list itself, with no model call. See docs/execution.md.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { isObject } from "../load/json.js";
import type { Edge, Json, Stage } from "../model/types.js";
import type { StageOutputs } from "./command-stage.js";
import {
  GATE_CHOICE_EVENTS,
  lastGateChoices,
  type GateChoices,
} from "./edge-gate.js";
import { edgeCondition, type EdgeCondition } from "./edge-when.js";
import type { SameWork } from "./event-payloads.js";
import {
  MAX_LOGGED_VALUE,
  type EdgeConditionPayload,
  type EventType,
  type OfsEvent,
} from "./events.js";
import { roundEvents } from "./rounds.js";
import type { Store } from "./store.js";

/** The event types `sameWorkSince` reads; `store.eventsOf` is given this list. */
const WORK_EVENTS = [
  "output.accepted",
  "stage.ended",
  "edge.chosen",
  "task.reopened",
] as const satisfies readonly EventType[];

/** One visit of a stage: the value it ended with, as JSON text, and the commit it ended at. */
interface Ended {
  value: string | undefined;
  visit: number;
  commit: string | null;
}

/**
 * What `workUnchanged` asks: the earlier visit after which `stage` was last left with the value
 * `output` has now, when that visit ended at the commit this one did. Undefined when the stage was
 * not left with that value before, when the commit is another, and when the log holds no commit (a
 * task without a repository, or with several): what is not known to be unchanged counts as
 * changed. A visit that ended with no edge taken from it does not count: no other stage had a turn
 * after it. Only visits of the round the task is in count.
 */
export function sameWorkSince(
  events: readonly OfsEvent[],
  stage: string,
  output: string,
): SameWork | undefined {
  const left = new Map<string, Ended>();
  let value: string | undefined;
  let now: Ended | undefined;
  for (const event of roundEvents(events)) {
    if (event.stage !== stage) continue;
    if (event.type === "output.accepted") {
      const { outputs } = event.payload;
      value = isObject(outputs) ? JSON.stringify(outputs[output]) : undefined;
    } else if (event.type === "stage.ended") {
      const { visit, headCommit } = event.payload;
      now = { value, visit, commit: headCommit };
    } else if (event.type === "edge.chosen" && now?.value !== undefined) {
      left.set(now.value, now);
    }
  }
  if (now?.value === undefined || now.commit === null) return undefined;
  const before = left.get(now.value);
  return before?.commit === now.commit
    ? { visit: before.visit, commit: now.commit }
    : undefined;
}

/** What the conditions of an edge list read of a task. */
export interface EdgeFacts {
  outputs: StageOutputs;
  gates: GateChoices;
  /** The earlier visit since which the work has not changed (`sameWorkSince`). */
  sameWork: (stage: string, output: string) => SameWork | undefined;
}

/** The facts of a task, from its outputs and its log. */
export function edgeFacts(store: Store, taskId: string): EdgeFacts {
  return {
    outputs: store.outputs(taskId),
    gates: lastGateChoices(store.eventsOf(taskId, GATE_CHOICE_EVENTS)),
    // The log is read for this only when a condition asks for it and its value holds.
    sameWork: (stage, output) =>
      sameWorkSince(store.eventsOf(taskId, WORK_EVENTS), stage, output),
  };
}

/** A JSON object, decoded at the boundary: a stage's outputs are read by key. */
const JsonObjectSchema = z.record(z.string(), z.json());

/** The edge the conditions chose, or why none of them could be followed. */
export type OutputChoice =
  | {
      /** 1-based position in the edge list, as `edge.chosen.choice` holds it. */
      choice: number;
      /** The condition that held; absent for the edge that carries none. */
      condition?: EdgeConditionPayload;
      /** Why this edge, for the event: only set for the edge without a condition. */
      reason?: string;
    }
  | { failed: string };

/** The value a condition read, and the text of it for a message. */
interface Seen {
  value: Json | undefined;
  text: string;
}

function seen(value: Json | undefined): Seen {
  return { value, text: value === undefined ? "none" : JSON.stringify(value) };
}

/**
 * What the condition names: the output of the stage it names, or the choice of the last answer
 * to its gate in this visit of that stage.
 */
function read(condition: EdgeCondition, from: string, facts: EdgeFacts): Seen {
  const { outputs, gates } = facts;
  const stage = condition.of ?? from;
  if (condition.gate !== undefined)
    return seen(gates.get(stage)?.get(condition.gate));
  const output = condition.output;
  const held = JsonObjectSchema.safeParse(outputs[stage]?.outputs);
  return seen(held.success ? held.data[output] : undefined);
}

/** Whether the value the stage holds satisfies the condition (strict, no conversion). */
export function holds(
  condition: EdgeCondition,
  value: Json | undefined,
): boolean {
  if (value === undefined) return false;
  if (condition.in !== undefined) return condition.in.includes(value);
  return condition.equals === value;
}

/** Whether the condition of an edge that leaves `from` holds by the facts, unchanged work included. */
export function conditionHolds(
  condition: EdgeCondition,
  from: string,
  facts: EdgeFacts,
): boolean {
  if (!holds(condition, read(condition, from, facts).value)) return false;
  return (
    !condition.workUnchanged ||
    facts.sameWork(from, condition.output) !== undefined
  );
}

/** The condition as the event holds it: a long value by digest and length. */
function payload(
  condition: EdgeCondition,
  from: string,
  value: Seen,
): EdgeConditionPayload {
  const out: EdgeConditionPayload = { of: condition.of ?? from };
  if (condition.gate !== undefined) out.gate = condition.gate;
  else out.output = condition.output;
  if (value.text.length > MAX_LOGGED_VALUE) {
    out.digest = createHash("sha256").update(value.text).digest("hex");
    out.length = value.text.length;
    return out;
  }
  if (value.value !== undefined) out.value = value.value;
  return out;
}

/** What one condition wanted, for the message of a list where none held. */
function wanted(condition: EdgeCondition, from: string, value: Seen): string {
  const of = condition.of ?? from;
  const expected =
    condition.in !== undefined
      ? `in ${JSON.stringify(condition.in)}`
      : `equals ${JSON.stringify(condition.equals)}`;
  const subject =
    condition.gate !== undefined
      ? `gate ${condition.gate} of ${of}`
      : `${of}.${condition.output}`;
  return `${subject} ${expected} (saw ${value.text})`;
}

/**
 * Follows an edge list whose edges carry conditions: the first edge in order whose condition
 * holds, else the edge without a condition, else nothing (the task fails with every condition
 * and the value it saw).
 */
export function chooseByCondition(
  edges: readonly Edge[],
  from: string,
  facts: EdgeFacts,
): OutputChoice {
  const unconditional: number[] = [];
  const missed: string[] = [];
  for (const [index, edge] of edges.entries()) {
    const condition = edgeCondition(edge);
    if (condition === undefined) {
      unconditional.push(index + 1);
      continue;
    }
    const value = read(condition, from, facts);
    if (!holds(condition, value.value)) {
      missed.push(wanted(condition, from, value));
      continue;
    }
    const chosen = payload(condition, from, value);
    if (condition.workUnchanged) {
      const same = facts.sameWork(from, condition.output);
      if (same === undefined) {
        missed.push(
          `${wanted(condition, from, value)} with the work unchanged (it is not known to be)`,
        );
        continue;
      }
      chosen.workUnchanged = same;
    }
    return { choice: index + 1, condition: chosen };
  }
  const fallback = unconditional[0];
  if (fallback !== undefined) {
    return {
      choice: fallback,
      reason: "no condition held; this edge carries none",
    };
  }
  return {
    failed: `no edge after ${from} could be followed: ${missed.join("; ")}`,
  };
}

/** Where the runtime goes after `stage` by itself; undefined when a worker has to choose. */
export function decidedTarget(
  stage: Stage,
  facts: EdgeFacts,
): string | undefined {
  if (stage.to.every((edge) => edgeCondition(edge) === undefined))
    return stage.to.length === 1 ? stage.to[0]?.to : undefined;
  const picked = chooseByCondition(stage.to, stage.name, facts);
  return "failed" in picked ? undefined : stage.to[picked.choice - 1]?.to;
}
