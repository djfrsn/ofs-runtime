/**
 * The proof plan: validation of the `x-proof` record a plan stage returns, its digest, the
 * text a person approves, and the plan state read back from a task's events.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import type { OfsEvent } from "../exec/events.js";
import {
  commandPaths,
  defaultPermissionPolicy,
  evaluatePermission,
} from "../harness/permissions.js";
import type { Json, JsonObject } from "../model/types.js";
import type {
  PlanCriterion,
  Proof,
  ProofPlan,
  ProofPlanApprovedPayload,
  ProofPlanRecordedPayload,
} from "./types.js";

/** The outputs key of the plan record. */
export const PLAN_KEY = "x-proof";

/** Top-level output keys where an agent might report proof results or evidence. Ignored, never trusted. */
const AGENT_EVIDENCE_KEYS = [
  "x-proof-results",
  "proofResults",
  "proof-results",
  "evidence",
  "x-evidence",
] as const;
/** Keys of an `x-proof` record, and of its criteria, that would carry results. Removed before validation. */
const PLAN_RESULT_KEYS = ["results", "evidence", "status"] as const;
const CRITERION_RESULT_KEYS = [
  "status",
  "result",
  "results",
  "evidence",
  "passed",
  "verified",
  "proven",
] as const;

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** JSON with object keys sorted, so equal values have equal digests. */
function canonicalJson(value: Json): string {
  if (Array.isArray(value))
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function planDigest(plan: ProofPlan): string {
  return sha256(canonicalJson(plan as unknown as Json));
}

// ---------------------------------------------------------------------------
// Agent-supplied evidence
// ---------------------------------------------------------------------------

export interface AgentEvidence {
  /** Paths of the ignored values, e.g. `outputs.evidence`, `outputs.x-proof.criteria[0].status`. */
  keys: string[];
  digest: string;
}

/** Proof results or evidence the agent put in its outputs. Undefined when there are none. */
export function findAgentEvidence(outputs: Json): AgentEvidence | undefined {
  if (!isObject(outputs)) return undefined;
  const keys: string[] = [];
  const values: Json[] = [];
  for (const key of AGENT_EVIDENCE_KEYS) {
    const value = outputs[key];
    if (value !== undefined) {
      keys.push(`outputs.${key}`);
      values.push(value);
    }
  }
  const record = outputs[PLAN_KEY];
  if (isObject(record)) {
    for (const key of PLAN_RESULT_KEYS) {
      const value = record[key];
      if (value !== undefined) {
        keys.push(`outputs.${PLAN_KEY}.${key}`);
        values.push(value);
      }
    }
    if (Array.isArray(record["criteria"])) {
      record["criteria"].forEach((c, i) => {
        if (!isObject(c)) return;
        for (const key of CRITERION_RESULT_KEYS) {
          const value = c[key];
          if (value !== undefined) {
            keys.push(`outputs.${PLAN_KEY}.criteria[${i}].${key}`);
            values.push(value);
          }
        }
      });
    }
  }
  return keys.length > 0
    ? { keys, digest: sha256(canonicalJson(values)) }
    : undefined;
}

/** A copy of an `x-proof` record without result keys. */
function stripResults(record: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(record))
    if (!PLAN_RESULT_KEYS.some((key) => key === k)) out[k] = v;
  if (Array.isArray(record["criteria"])) {
    out["criteria"] = record["criteria"].map((c) => {
      if (!isObject(c)) return c;
      const copy: JsonObject = {};
      for (const [k, v] of Object.entries(c))
        if (!CRITERION_RESULT_KEYS.some((key) => key === k)) copy[k] = v;
      return copy;
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** An `x-proof` record that matches `schemas/x-proof.schema.json`. */
interface ProofPlanRecord {
  criteria: Array<{ id: string; text: string; proof?: Proof | null }>;
}

let validator: ValidateFunction<ProofPlanRecord> | undefined;
let ajv: Ajv2020 | undefined;

interface PlanValidator {
  validate: ValidateFunction<ProofPlanRecord>;
  ajv: Ajv2020;
}

function schemaValidator(): PlanValidator {
  if (!validator || !ajv) {
    ajv = new Ajv2020({ allErrors: true, strict: false });
    const schema: JsonObject = JSON.parse(
      readFileSync(
        new URL("../../schemas/x-proof.schema.json", import.meta.url),
        "utf8",
      ),
    );
    validator = ajv.compile<ProofPlanRecord>(schema);
  }
  return { validate: validator, ajv };
}

export interface PlanContext {
  /** Labels (`owner/name`, or `forge:owner/name`) of the factory's non-deferred repositories. */
  repositories: string[];
  allowUnproven: boolean;
}

export type PlanCheck =
  | { ok: true; plan: ProofPlan; unproven: string[] }
  | { ok: false; error: string };

/** The shell commands of a proof (the runtime runs each). */
function proofCommands(proof: Proof): string[] {
  switch (proof.type) {
    case "human":
      return [];
    case "artifact":
      return proof.run !== undefined ? [proof.run] : [];
    default:
      return [proof.run];
  }
}

/** Why the default permission policy would refuse `command` to an agent, or undefined. */
export function deniedReason(command: string): string | undefined {
  const workspace = "/ofs-proof-checkout";
  const decision = evaluatePermission(defaultPermissionPolicy(), {
    kind: "execute",
    title: "proof",
    command,
    paths: commandPaths(command),
    workspace,
  });
  return decision.action === "deny" && decision.rule !== undefined
    ? decision.reason
    : undefined;
}

/** The repository a proof runs in, from its `repository` or the factory's only repository. */
export function proofRepository(
  proof: Proof,
  repositories: readonly string[],
): string | undefined {
  if (proof.repository === undefined)
    return repositories.length === 1 ? repositories[0] : undefined;
  const wanted = proof.repository.toLowerCase();
  return repositories.find(
    (r) => r.toLowerCase() === wanted || r.toLowerCase().endsWith(`:${wanted}`),
  );
}

/** What is wrong with one criterion's proof: where it runs, and commands the policy refuses. */
function proofProblems(
  id: string,
  proof: Proof,
  context: PlanContext,
): string[] {
  const problems: string[] = [];
  if (proof.type !== "human") {
    if (context.repositories.length === 0)
      problems.push(
        `criterion ${id}: the factory has no repository to run the proof in`,
      );
    else if (proofRepository(proof, context.repositories) === undefined) {
      problems.push(
        proof.repository === undefined
          ? `criterion ${id}: name the repository of the proof ("repository": one of ${context.repositories.join(", ")})`
          : `criterion ${id}: repository ${proof.repository} is not a repository of the factory (${context.repositories.join(", ")})`,
      );
    }
  }
  for (const command of proofCommands(proof)) {
    const denied = deniedReason(command);
    if (denied !== undefined)
      problems.push(
        `criterion ${id}: the command ${JSON.stringify(command)} is not allowed (${denied})`,
      );
  }
  return problems;
}

/**
 * Checks the stage outputs of a plan stage. Result keys the agent added are removed first (they
 * are logged separately as ignored evidence). Errors read as feedback for the agent.
 */
export function checkPlan(outputs: Json, context: PlanContext): PlanCheck {
  if (!isObject(outputs) || !isObject(outputs[PLAN_KEY])) {
    return {
      ok: false,
      error: `outputs must hold the proof plan under the key "${PLAN_KEY}": { "criteria": [ { "id", "text", "proof": { "type", ... } } ] }`,
    };
  }
  const record = stripResults(outputs[PLAN_KEY]);
  const { validate, ajv: a } = schemaValidator();
  if (!validate(record)) {
    return {
      ok: false,
      error: `the ${PLAN_KEY} record does not match its schema: ${a.errorsText(validate.errors, { dataVar: PLAN_KEY })}`,
    };
  }
  const criteria: PlanCriterion[] = record.criteria.map((c) => ({
    id: c.id,
    text: c.text,
    proof: c.proof ?? null,
  }));
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const c of criteria) {
    if (seen.has(c.id)) problems.push(`criterion id ${c.id} is used twice`);
    seen.add(c.id);
  }
  const missing = criteria.filter((c) => c.proof === null).map((c) => c.id);
  if (missing.length > 0 && !context.allowUnproven) {
    problems.push(
      `every criterion needs a proof method; ${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} none (use "type": "human" for what only a person can check)`,
    );
  }
  for (const c of criteria) {
    if (c.proof === null) continue;
    problems.push(...proofProblems(c.id, c.proof, context));
  }
  if (problems.length > 0)
    return {
      ok: false,
      error: `the proof plan is not accepted: ${problems.join("; ")}`,
    };
  return { ok: true, plan: { criteria }, unproven: missing };
}

// ---------------------------------------------------------------------------
// What a person approves
// ---------------------------------------------------------------------------

/** One line per command the runtime will run, labelled with the criterion and where it runs. */
export function planCommands(plan: ProofPlan, setup?: string): string[] {
  const out: string[] = [];
  if (setup !== undefined) out.push(`setup (in each clean checkout): ${setup}`);
  for (const c of plan.criteria) {
    const p = c.proof;
    if (p === null) continue;
    switch (p.type) {
      case "command":
        out.push(`${c.id} (command, on the head commit): ${p.run}`);
        break;
      case "test":
        out.push(
          `${c.id} (test, must fail on the base commit and pass on the head commit): ${p.run}`,
        );
        break;
      case "screenshot":
      case "video":
        out.push(
          `${c.id} (${p.type}, on the head commit, ${p.viewports ? `once per viewport: ${p.viewports.map((v) => `${v.width}x${v.height}`).join(", ")}` : "once"}): ${p.run}`,
        );
        break;
      case "metric":
        out.push(
          `${c.id} (metric, on the head commit and the base commit): ${p.run}`,
        );
        break;
      case "artifact":
        if (p.run !== undefined)
          out.push(
            `${c.id} (artifact check of ${p.path}, on the head commit): ${p.run}`,
          );
        break;
      case "human":
        break;
    }
  }
  return out;
}

/** What a metric must print: its bound and its change from the base commit. */
function metricBounds(p: Extract<Proof, { type: "metric" }>): string {
  const parts: string[] = [];
  if (p.bound !== undefined)
    parts.push(
      `${p.direction === "lower" ? "at most" : "at least"} ${p.bound}`,
    );
  if (p.minChange !== undefined)
    parts.push(
      `${p.direction === "lower" ? "lower" : "higher"} than on the base commit by at least ${p.minChange}`,
    );
  return parts.join(" and ");
}

function proofText(p: Proof | null): string {
  if (p === null) return "no proof method: carried as UNPROVEN";
  const where = p.repository !== undefined ? ` in ${p.repository}` : "";
  switch (p.type) {
    case "command":
      return `command${where}: \`${p.run}\` exits 0 on the head commit`;
    case "test":
      return `test${where}: \`${p.run}\` fails on the base commit and passes on the head commit; test files ${p.files.join(", ")}`;
    case "screenshot":
      return `screenshot${where}: \`${p.run}\` at ${p.viewports.map((v) => `${v.width}x${v.height}`).join(", ")} writes ${p.files.join(", ")} and exits 0`;
    case "video":
      return `video${where}: \`${p.run}\` writes ${p.files.join(", ")} and exits 0`;
    case "metric":
      return `metric${where}: \`${p.run}\` prints a number ${metricBounds(p)}`;
    case "artifact":
      return `artifact${where}: ${p.path} ${p.digest !== undefined ? `has sha256 ${p.digest}` : `passes \`${p.run ?? ""}\``}`;
    case "human":
      return `needs a human${p.instructions !== undefined ? `: ${p.instructions}` : ""}`;
  }
}

/** What the plan text says besides the plan: the approving answers, the setup command and the digest. */
export interface PlanTextOptions {
  approve: string[];
  setup?: string;
  digest: string;
}

/** The plan as a person reads it at the approval gate: every criterion and every command. */
export function renderPlanText(
  plan: ProofPlan,
  options: PlanTextOptions,
): string {
  const lines = ["Proof plan (sha256 " + options.digest + "):"];
  for (const c of plan.criteria)
    lines.push(`- ${c.id}: ${c.text}`, `    proof: ${proofText(c.proof)}`);
  const commands = planCommands(plan, options.setup);
  lines.push(
    "",
    "The runtime will run these commands itself, outside the agent permission policy, in clean checkouts:",
  );
  lines.push(
    ...(commands.length > 0 ? commands.map((c) => `  ${c}`) : ["  (none)"]),
  );
  lines.push(
    "",
    `Approving (${options.approve.join(" or ")}) lets implementation start against this plan.`,
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Plan state from the log
// ---------------------------------------------------------------------------

export interface PlanState {
  /** The latest recorded plan, with the stage that recorded it. */
  recorded?: ProofPlanRecordedPayload & { stage: string };
  /** Its approval, when the latest recorded plan was approved. */
  approved?: ProofPlanApprovedPayload;
}

/** The latest recorded plan of a task and whether it is approved. A newer recorded plan voids an earlier approval. */
export function planState(events: readonly OfsEvent[]): PlanState {
  const state: PlanState = {};
  for (const e of events) {
    if (e.type === "proof.plan.recorded") {
      state.recorded = {
        ...e.payload,
        stage: e.stage ?? "",
      };
      delete state.approved;
    } else if (e.type === "proof.plan.approved") {
      const p = e.payload;
      if (state.recorded && p.planDigest === state.recorded.planDigest)
        state.approved = p;
    }
  }
  return state;
}
