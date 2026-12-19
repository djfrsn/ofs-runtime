/**
 * Readers for the proof settings under `x-ofs` (the loader validates their shape against
 * `schemas/x-ofs.schema.json`; these readers still refuse to guess on bad input).
 *
 * - stage `x-ofs.proofPlan: { gate, approve? }`: the stage returns an `x-proof` record; the
 *   named gate of this stage approves it.
 * - stage `x-ofs.evidence: collect`: after the stage's checks pass and its work is committed,
 *   the runtime proves every criterion of the approved plan.
 * - factory `x-ofs.proof: { allowUnproven?, mutation?, setup? }`.
 */
import { ConfigError, gateSettings } from "../exec/config.js";
import type {
  EffectiveFactory,
  Json,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";

export interface ProofPlanSettings {
  gate: string;
  /** Answers of the gate that approve the plan: `approve`, else the gate's first allowed answer. */
  approve: string[];
}

export interface FactoryProofSettings {
  /** Carry criteria without a proof method as `unproven` instead of rejecting the plan. */
  allowUnproven: boolean;
  /** Run the mutation check on `test` and `command` proofs. */
  mutation: boolean;
  /** Command run in each clean checkout before a proof command (for example `npm ci`). */
  setup?: string;
}

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function xofs(ext: JsonObject): JsonObject {
  const v = ext["x-ofs"];
  return isObject(v) ? v : {};
}

/** The stage's `x-ofs.proofPlan`, or undefined. Throws `ConfigError` when it names no allowed gate. */
export function proofPlanSettings(stage: Stage): ProofPlanSettings | undefined {
  const value = xofs(stage.ext)["proofPlan"];
  if (value === undefined || value === null) return undefined;
  const where = `stage ${stage.name}: x-ofs.proofPlan`;
  if (
    !isObject(value) ||
    typeof value["gate"] !== "string" ||
    value["gate"] === ""
  )
    throw new ConfigError(`${where} needs a gate`);
  const gate = stage.gates.find((g) => g.name === value["gate"]);
  if (!gate)
    throw new ConfigError(
      `${where}.gate ${value["gate"]} is not a gate of the stage`,
    );
  const answers = gateSettings(stage, gate).answers;
  if (!answers)
    throw new ConfigError(`${where}.gate ${value["gate"]} needs x-ofs.answers`);
  let approve = [answers[0] as string];
  if (value["approve"] !== undefined && value["approve"] !== null) {
    if (
      !Array.isArray(value["approve"]) ||
      value["approve"].length === 0 ||
      !value["approve"].every(
        (a) => typeof a === "string" && answers.includes(a),
      )
    ) {
      throw new ConfigError(
        `${where}.approve must be a non-empty list of answers of gate ${value["gate"]}`,
      );
    }
    approve = value["approve"] as string[];
  }
  return { gate: value["gate"], approve };
}

/** True when the stage sets `x-ofs.evidence: collect`. */
export function collectsEvidence(stage: Stage): boolean {
  return xofs(stage.ext)["evidence"] === "collect";
}

export function factoryProofSettings(
  factory: EffectiveFactory,
): FactoryProofSettings {
  const value = xofs(factory.ext)["proof"];
  const p = isObject(value) ? value : {};
  const out: FactoryProofSettings = {
    allowUnproven: p["allowUnproven"] === true,
    mutation: p["mutation"] === true,
  };
  if (typeof p["setup"] === "string" && p["setup"].trim() !== "")
    out.setup = p["setup"];
  return out;
}

/** Every stage of the blueprint, nested scopes included. */
export function allStages(factory: EffectiveFactory): Stage[] {
  const out: Stage[] = [];
  const walk = (scope: Scope) => {
    for (const stage of Object.values(scope.stages)) {
      out.push(stage);
      if (stage.kind === "scope") walk(stage.scope);
    }
  };
  if (factory.blueprint) walk(factory.blueprint.root);
  return out;
}

/** True when any stage of the factory uses proof settings. A factory without them runs exactly as before. */
export function usesProof(factory: EffectiveFactory): boolean {
  return allStages(factory).some(
    (s) => xofs(s.ext)["proofPlan"] !== undefined || collectsEvidence(s),
  );
}
