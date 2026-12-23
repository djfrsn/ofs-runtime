/**
 * The proof that moving the payloads out of `src/exec/events.ts` into `src/exec/events/` changed
 * no event: `Before` is `PayloadMap` as it stood before the move, without its comments, and the
 * typecheck fails here when a type name, a field or an optionality differs from it.
 *
 * It proves that one move and is not a list to keep up to date: the first change that adds or
 * alters an event on purpose deletes this file, so that no two branches meet in it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ArtifactPayloadMap } from "../../src/deliver/artifact-types.js";
import type {
  StackPayloadMap,
  TaskOnto,
} from "../../src/deliver/stack-types.js";
import type { DeliverPayloadMap } from "../../src/deliver/types.js";
import type { DocumentPayloadMap } from "../../src/documents/types.js";
import type { Actor } from "../../src/exec/actor.js";
import type { WorkStoppedPayloadMap } from "../../src/exec/cancel-watch.js";
import type {
  BenchCheckPayload,
  CheckRanPayload,
  CommandOutcome,
  CriterionOp,
  DelegateRulePayload,
  EdgeChoice,
  EdgeOption,
  GateMode,
  OutputAcceptedPayload,
  ReviewIndependence,
  RiskTier,
  ScoreTarget,
  TaskCriteriaPayload,
  TaskCriterion,
  TaskResolvedPayload,
  TextRef,
  TurnCutPayload,
  TurnTimesPayload,
  Usage,
  WorkspacePreparedPayload,
} from "../../src/exec/event-payloads.js";
import type { PayloadMap, TaskStatusValue } from "../../src/exec/events.js";
import type { FactorySourceRecord } from "../../src/exec/factory-source-types.js";
import type { GateNotePayloadMap } from "../../src/exec/gate-note-types.js";
import type { HoldPayloadMap } from "../../src/exec/hold-types.js";
import type { Position } from "../../src/exec/position.js";
import type { SessionConfigPayloadMap } from "../../src/exec/session-config-types.js";
import type { StepPayloadMap } from "../../src/exec/step-types.js";
import type { TurnGuardPayloadMap } from "../../src/exec/turn-guard-types.js";
import type {
  PendingLimitEdge,
  VisitLimitEdgePayload,
} from "../../src/exec/visit-limit-types.js";
import type { Json, TurnKind } from "../../src/model/types.js";
import type {
  ProofAgentEvidenceIgnoredPayload,
  ProofEvidenceCollectedPayload,
  ProofPlanApprovedPayload,
  ProofPlanRecordedPayload,
  ProofTamperFlaggedPayload,
} from "../../src/proof/types.js";
import type { PostReviewPayloadMap } from "../../src/review/post-types.js";

type ModulePayloads = HoldPayloadMap &
  WorkStoppedPayloadMap &
  DocumentPayloadMap &
  TurnGuardPayloadMap &
  DeliverPayloadMap &
  StackPayloadMap &
  ArtifactPayloadMap &
  PostReviewPayloadMap &
  SessionConfigPayloadMap &
  GateNotePayloadMap &
  StepPayloadMap;

interface Before extends ModulePayloads {
  "task.created": TaskCriteriaPayload & {
    request: string;
    entryStage?: string;
    risk?: RiskTier;
    ticket?: string;
    name?: string;
    branch?: string;
    effort?: Record<string, string>;
    onto?: TaskOnto;
    position: Position;
    factoryDigest?: string;
    factorySource?: FactorySourceRecord;
    harness?: { type: string; source: string; by?: string };
    actor?: Actor;
  };
  "task.completed": { result: Json };
  "task.failed": { reason: string; step: string };
  "task.cancelled": {
    reason: string;
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  "task.retried": {
    by: string;
    channel: string;
    interactive?: boolean;
    previousFailure: string;
    note?: string;
    position: Position;
    actor?: Actor;
  };
  "task.resolved": TaskResolvedPayload;
  "task.override": {
    by: string;
    channel: string;
    text: string;
    change: Json;
    actor?: Actor;
  };
  "runner.started": {
    runner: string;
    takeover?: { previousRunner: string };
    actor?: Actor;
  };
  "runner.stopped": { runner: string; status: TaskStatusValue; actor?: Actor };
  error: { during: string; message: string; cut?: TurnCutPayload };
  "scope.entered": { scope: string };
  "scope.left": { scope: string; endedAt: string; result: Json };
  "visit.counted": { visit: number; maxVisits: number; atLimitGate?: boolean };
  "visit.limit": { visit: number; maxVisits: number };
  "stage.started": {
    visit: number;
    kind: "leaf" | "scope";
    mode: "inline" | "child";
    session?: "worker" | "fresh";
    headCommit: string | null;
    baseCommit: string | null;
  };
  "stage.ended": { visit: number; headCommit: string | null };
  "workspace.prepared": WorkspacePreparedPayload;
  "workspace.committed": {
    visit: number;
    repository: string;
    dir: string;
    commit: string;
    paths: string[];
    pathCount: number;
  };
  "edge.chosen": EdgeChoice & {
    scope: string;
    from: string;
    to: string;
    options: EdgeOption[];
    kickback: boolean;
    afterGates?: string[];
    atVisitLimit?: VisitLimitEdgePayload;
  };
  "edge.rejected": {
    scope: string;
    from: string;
    attempt: number;
    reason: string;
    options: EdgeOption[];
  };
  "session.started": {
    sessionKey: string;
    sessionId: string | null;
    replayed: boolean;
  };
  "session.resumed": { sessionKey: string; sessionId: string | null };
  "turn.completed": {
    kind: TurnKind;
    sessionKey: string;
    attempt: number;
    visit?: number;
    gate?: string;
    afterGate?: string;
    prompt: TextRef;
    reply: TextRef;
    toolCalls: number;
    usage?: Usage;
    stopReason?: string;
  } & TurnTimesPayload;
  "permission.decided": {
    tool: string;
    toolKind: string;
    command?: string;
    decision: "allowed" | "denied";
    decidedAt?: string;
  };
  "output.rejected": { visit: number; attempt: number; reason: string };
  "output.accepted": OutputAcceptedPayload;
  "check.ran": CheckRanPayload;
  "command.started": {
    visit: number;
    shell: string;
    command: string;
    cwd?: string;
    outputsFile: string;
    run?: number;
  };
  "command.ended": {
    visit: number;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    result: CommandOutcome;
    output: TextRef;
    reason?: string;
    run?: number;
  };
  "command.retry_scheduled": {
    visit: number;
    run: number;
    exitCode: number | null;
    intervalSeconds: number;
    dueAt: string;
    firstStartedAt: string;
    maxRuns?: number;
    timeoutSeconds?: number;
    note?: string;
  };
  "gate.evaluated": {
    gate: string;
    open: boolean;
    how: "unconditional" | "openIf" | "model";
    command?: string;
    exitCode?: number | null;
    reason?: string;
  };
  "gate.rejected": { gate: string; attempt: number; reason: string };
  "gate.opened": {
    gateId: string;
    gate: string;
    mode: GateMode;
    prompt: string;
    expectedOutputs: string;
    answers?: string[];
    answeredBy?: "person";
    presented: string;
    question?: string;
    visitLimit?: PendingLimitEdge;
  };
  "gate.answered": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    by: string;
    channel: string;
    interactive?: boolean;
    delegate?: string;
    rule?: DelegateRulePayload;
    criteria?: TaskCriterion[];
    criteriaOps?: CriterionOp[];
    actor?: Actor;
  };
  "gate.answer_rejected": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    by: string;
    channel: string;
    delegate?: string;
    reason: string;
    actor?: Actor;
  };
  "gate.resumed": {
    gateId: string;
    gate: string;
    mode: GateMode;
  };
  "score.rejected": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    attempt: number;
    reason: string;
  };
  "score.recorded": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    label: string;
    score: number;
    passingScore: number;
    passed: boolean;
    reason: string;
    validated: boolean;
    rubricDigest: string;
    attempts: number;
    actor?: Actor;
  };
  "score.failed": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    attempts: number;
    reason: string;
    actor?: Actor;
  };
  "bench.check.ran": BenchCheckPayload;
  "bench.trial.ended": {
    runId: string;
    suite: string;
    configuration: string;
    task: string;
    trial: number;
    outcome: string;
    reason?: string;
  };
  "risk.computed": {
    visit: number;
    tier: RiskTier;
    mechanicalTier: RiskTier;
    declaredTier: string | null;
    modelTier: string | null;
    reasons: string[];
  };
  "review.assigned": {
    visit: number;
    role: string;
    adapter: string;
    model: string;
    reasoningLevel?: string;
    author: string;
    authorAdapter: string;
    authorModel: string;
    independence: ReviewIndependence;
    escalated: boolean;
    escalationMissing: boolean;
  };
  "review.skipped": { visit: number; tier: RiskTier; reason: string };
  "proof.plan.recorded": ProofPlanRecordedPayload;
  "proof.plan.approved": ProofPlanApprovedPayload;
  "proof.agent_evidence.ignored": ProofAgentEvidenceIgnoredPayload;
  "proof.evidence.collected": ProofEvidenceCollectedPayload;
  "proof.tamper.flagged": ProofTamperFlaggedPayload;
  "step.committed": {
    step: string;
    status: TaskStatusValue;
    position: Position;
  };
}

/** Assignable in both directions. */
type BothWays<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

/**
 * The same type to the compiler. Needed beside `BothWays`: an object with an optional field and
 * the same object without that field are assignable to each other.
 */
type Identical<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

/** The type names that only one of the two maps has. */
type OneSided =
  | Exclude<keyof Before, keyof PayloadMap>
  | Exclude<keyof PayloadMap, keyof Before>;

/** The type names whose payload differs. */
type Changed = {
  [K in keyof Before & keyof PayloadMap]: [
    BothWays<PayloadMap[K], Before[K]>,
    Identical<PayloadMap[K], Before[K]>,
  ] extends [true, true]
    ? never
    : K;
}[keyof Before & keyof PayloadMap];

/** Does not compile for any type but `never`. */
type None<T extends never> = T;

const FOLDER = new URL("../../src/exec/events/", import.meta.url);

describe("the payloads of the event log, by area", () => {
  it("are the ones events.ts held, type by type (the typecheck is the test)", () => {
    const oneSided: None<OneSided>[] = [];
    const changed: None<Changed>[] = [];
    expect([...oneSided, ...changed]).toEqual([]);
  });

  it("are written in one map per area, and none in events.ts", () => {
    const files = readdirSync(FOLDER);
    expect(files.length).toBeGreaterThan(0);
    const joined = readFileSync(new URL("../events.ts", FOLDER), "utf8");
    expect(joined).not.toMatch(/^ {2}"[a-z_.]+":/m);
    expect(joined.split("\n").length).toBeLessThan(200);
    for (const file of files) {
      const text = readFileSync(new URL(file, FOLDER), "utf8");
      const maps = [...text.matchAll(/^export interface (\w+PayloadMap) /gm)];
      expect(maps, file).toHaveLength(1);
      expect(joined, file).toContain(`${maps[0]![1]!},`);
      expect(text.split("\n").length, file).toBeLessThanOrEqual(300);
    }
  });
});
