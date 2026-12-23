/**
 * The record of a gate's policy: its assessments against what a person then answered, computed
 * from the log each time it is asked for and never stored. Only assessments made under the policy
 * as it is now count, so editing the policy voids the record and a new one starts.
 */
import type { EventOf } from "../exec/events.js";
import { BlueprintIndex } from "../exec/graph.js";
import type { Store } from "../exec/store.js";
import { isObject } from "../load/json.js";
import type { EffectiveFactory, Gate } from "../model/types.js";
import { isPersonAction } from "../numbers/gates.js";
import { gatePolicy, type Policy } from "./policy.js";
import type { AutonomyResult } from "./types.js";

/** The highest share of misses a policy may have; reported, and nothing acts on it yet. */
const MAX_MISS_RATE = 0.05;

const RECORD_EVENTS = ["autonomy.assessed", "gate.answered"] as const;

type RecordEvent = EventOf<(typeof RECORD_EVENTS)[number]>;

/** A gate of the factory that has a policy. */
export interface PolicyGate {
  stage: string;
  gate: Gate;
  policy: Policy;
}

interface AutonomySample {
  taskId: string;
  gateId: string;
  result: AutonomyResult;
  /** What the person's answer says: `person` when it asked for changes, else `no-person`. */
  label: AutonomyResult;
  /** The policy said no person was needed, and the person asked for changes. */
  miss: boolean;
}

export interface AutonomyRecord {
  stage: string;
  gate: string;
  judge: string;
  policyDigest: string;
  /** Labelled assessments under this policy. */
  n: number;
  /** Share of them where the policy and the person agree; null without any. */
  agreement: number | null;
  /** How many of them the policy would have let go on without a person. */
  noPerson: number;
  misses: number;
  /** Misses as a share of `noPerson`; null when the policy never said `no-person`. */
  missRate: number | null;
  thresholds: { minSamples: number; maxMissRate: number };
  meetsThresholds: boolean;
  /** Assessments under this policy with no label: not answered yet, or not by a person at a terminal. */
  unlabelled: number;
  /** Assessments made under an earlier policy: they count for nothing. */
  void: number;
  samples: AutonomySample[];
}

/** Every gate with a policy, in the blueprint's order. */
export function policyGates(factory: EffectiveFactory): PolicyGate[] {
  if (factory.blueprint === undefined) return [];
  return BlueprintIndex.of(factory)
    .allStages()
    .flatMap((stage) =>
      stage.gates.flatMap((gate) => {
        const policy = gatePolicy(factory, gate);
        return policy === undefined
          ? []
          : [{ stage: stage.name, gate, policy }];
      }),
    );
}

/** Whether the gate declares the answer as one that asks for changes (`x-ofs.rework`). */
function asksForChanges(gate: Gate, choice: string): boolean {
  const x = gate.ext["x-ofs"];
  const listed = isObject(x) ? x["rework"] : undefined;
  return Array.isArray(listed) && listed.includes(choice);
}

/**
 * The label a person's answer gives an assessed gate: `person` for an answer the gate declares in
 * `x-ofs.rework`, `no-person` for any other of its answers. Where the task then went says nothing:
 * an approval can lead to a stage entered before, and a rework to one that never was. The gate's
 * answers are those it had then, as they are part of the policy's digest. Undefined when nobody
 * answered at an interactive terminal (an answer from the control room's page is recorded as not
 * interactive).
 */
function answerLabel(
  events: readonly RecordEvent[],
  gateId: string,
  gate: Gate,
): AutonomyResult | undefined {
  const answer = events.find(
    (e) => e.type === "gate.answered" && e.payload.gateId === gateId,
  );
  if (answer?.type !== "gate.answered" || !isPersonAction(answer.payload))
    return undefined;
  const { choice } = answer.payload;
  if (choice === undefined) return undefined;
  return asksForChanges(gate, choice) ? "person" : "no-person";
}

/** The gate's assessments of every task: those with a label, and how many have none or are void. */
function assessments(
  store: Store,
  { policy, gate, stage }: PolicyGate,
): Pick<AutonomyRecord, "samples" | "unlabelled" | "void"> {
  const samples: AutonomySample[] = [];
  let unlabelled = 0;
  let voided = 0;
  for (const task of store.listTasks()) {
    const events = store.eventsOf(task.id, RECORD_EVENTS);
    for (const e of events) {
      if (
        e.type !== "autonomy.assessed" ||
        e.stage !== stage ||
        e.payload.gate !== gate.name
      )
        continue;
      if (e.payload.policyDigest !== policy.digest) {
        voided += 1;
        continue;
      }
      const { gateId, result } = e.payload;
      const label = answerLabel(events, gateId, gate);
      if (label === undefined) {
        unlabelled += 1;
        continue;
      }
      const miss = result === "no-person" && label === "person";
      samples.push({ taskId: task.id, gateId, result, label, miss });
    }
  }
  return { samples, unlabelled, void: voided };
}

/** The record of one gate's policy over every task of the store. */
export function autonomyRecord(store: Store, at: PolicyGate): AutonomyRecord {
  const { policy, gate, stage } = at;
  const found = assessments(store, at);
  const { samples } = found;
  const n = samples.length;
  const noPerson = samples.filter((s) => s.result === "no-person").length;
  const misses = samples.filter((s) => s.miss).length;
  const missRate = noPerson === 0 ? null : misses / noPerson;
  const thresholds = {
    minSamples: policy.scorer?.validation.minSamples ?? 0,
    maxMissRate: MAX_MISS_RATE,
  };
  return {
    stage,
    gate: gate.name,
    judge: policy.scorer?.slug ?? policy.judge,
    policyDigest: policy.digest,
    n,
    agreement:
      n === 0 ? null : samples.filter((s) => s.result === s.label).length / n,
    noPerson,
    misses,
    missRate,
    thresholds,
    meetsThresholds:
      n >= thresholds.minSamples &&
      missRate !== null &&
      missRate <= thresholds.maxMissRate,
    ...found,
  };
}
