/**
 * The policy of a gate: `x-ofs.autonomy` and the scorer its `judge` names (docs/autonomy.md).
 * The schema validates the shape and `check.ts` the scorer; these readers refuse to guess.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { ConfigError } from "../exec/config.js";
import { isObject } from "../load/json.js";
import { effectiveScorers, type EffectiveScorer } from "../measure/scorers.js";
import type { EffectiveFactory, Gate } from "../model/types.js";
import { riskConfig } from "../review/risk.js";
import { DEFAULT_MAX_DIFF_BYTES } from "../review/settings.js";

const DEFAULT_VOTES = 3;

/** Largest diff in bytes the judge is asked about: what a reviewer is shown whole by default. */
export const MAX_ASSESSED_DIFF_BYTES = DEFAULT_MAX_DIFF_BYTES;

const NeverRuleSchema = z.strictObject({
  paths: z.array(z.string().min(1)).min(1).optional(),
  minDiffLines: z.number().int().min(0).optional(),
  testFilesChanged: z.boolean().optional(),
  dependencyChange: z.boolean().optional(),
});

/** One entry of `never`: it matches when every condition it sets holds. */
export type NeverRule = z.infer<typeof NeverRuleSchema>;

const Settings = z.strictObject({
  mode: z.literal("shadow").default("shadow"),
  require: z
    .array(
      z.enum([
        "checks-passed-first-run",
        "criteria-proven",
        "review-approved",
        "no-rework",
      ]),
    )
    .default([]),
  never: z.array(NeverRuleSchema).default([]),
  judge: z.string().min(1),
  votes: z.number().int().min(1).default(DEFAULT_VOTES),
});

type AutonomySettings = z.infer<typeof Settings>;

/** The gate's `x-ofs.autonomy` with its defaults; throws `ConfigError` when it is not usable. */
function autonomySettings(gate: Gate): AutonomySettings | undefined {
  const x = gate.ext["x-ofs"];
  if (!isObject(x) || x["autonomy"] === undefined || x["autonomy"] === null)
    return undefined;
  const parsed = Settings.safeParse(x["autonomy"]);
  if (!parsed.success)
    throw new ConfigError(
      `gate ${gate.name}: x-ofs.autonomy is not usable: ${z.prettifyError(parsed.error)}`,
    );
  return parsed.data;
}

export interface Policy extends AutonomySettings {
  /** The scorer `judge` names; absent when the factory has none of that name. */
  scorer?: EffectiveScorer;
  /** The factory's test files, for `testFilesChanged`. */
  testFiles: string[];
  digest: string;
}

/**
 * Everything that decides a result or its label: the scorer's text, labels and model, the lists,
 * the number of votes, and the gate's answers with those that ask for changes. The mode is left
 * out, because it says what is done with a result, not what it is.
 */
function policyDigest(policy: Omit<Policy, "digest">, gate: Gate): string {
  const x = gate.ext["x-ofs"];
  const { answers = null, rework = null } = isObject(x) ? x : {};
  const canonical = JSON.stringify({
    answers,
    rework,
    rubric: policy.scorer?.rubricDigest ?? null,
    model: policy.scorer?.model ?? null,
    require: policy.require,
    never: policy.never.map((rule) => [
      rule.paths ?? null,
      rule.minDiffLines ?? null,
      rule.testFilesChanged ?? null,
      rule.dependencyChange ?? null,
    ]),
    testFiles: policy.never.some((rule) => rule.testFilesChanged !== undefined)
      ? policy.testFiles
      : null,
    votes: policy.votes,
    maxDiffBytes: MAX_ASSESSED_DIFF_BYTES,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** The policy of a gate, or undefined when the gate has none. */
export function gatePolicy(
  factory: EffectiveFactory,
  gate: Gate,
): Policy | undefined {
  const settings = autonomySettings(gate);
  if (settings === undefined) return undefined;
  const scorers = effectiveScorers(factory);
  const scorer =
    scorers.find((s) => s.slug === settings.judge) ??
    scorers.find((s) => s.name === settings.judge);
  const policy: Omit<Policy, "digest"> = {
    ...settings,
    testFiles: riskConfig(factory).testFiles,
  };
  if (scorer !== undefined) policy.scorer = scorer;
  return { ...policy, digest: policyDigest(policy, gate) };
}
