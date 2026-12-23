/**
 * Risk tiers, computed mechanically from the factory's `x-ofs.risk` rules (docs/review.md).
 *
 *   low     machine checks only: no reviewer turn
 *   medium  a reviewer on the role's standard model
 *   high    the same role on its `escalation` model
 *
 * The effective tier is the maximum of the mechanical tier (the highest matching rule, else the
 * factory's `default`), the tier declared on the task (`ofs run --risk`) and the highest tier a
 * model put in a stage's outputs (`"x-risk"`). A model can raise the tier, never lower it.
 */
import type { PayloadMap, RiskTier } from "../exec/events.js";
import type { EffectiveFactory, Json, JsonObject } from "../model/types.js";
import { matchesAny } from "./glob.js";

const TIERS: readonly RiskTier[] = ["low", "medium", "high"];

/** Test files, unless the factory lists its own in `x-ofs.risk.testFiles`. */
const DEFAULT_TEST_FILES = [
  "*.test.*",
  "*.spec.*",
  "test/**",
  "tests/**",
  "**/__tests__/**",
];

/** The conditions a rule may set over a diff (`x-ofs.risk`, and `never` of `x-ofs.autonomy`). */
interface DiffConditions {
  /** Matches when any changed path matches any of these globs. */
  paths?: string[] | undefined;
  /** Matches when added plus removed lines are at least this many. */
  minDiffLines?: number | undefined;
  /** Matches when a test file changed (true) or when none did (false). */
  testFilesChanged?: boolean | undefined;
}

interface RiskRule extends DiffConditions {
  tier: RiskTier;
}

export interface RiskConfig {
  default: RiskTier;
  rules: RiskRule[];
  testFiles: string[];
}

export interface ChangedFile {
  path: string;
  added: number;
  removed: number;
}

export interface DiffStats {
  /** False when there is no git workspace to diff (a plain folder). */
  available: boolean;
  files: ChangedFile[];
}

/** A tier a model wrote in a stage's outputs, as `"x-risk": "<tier>"`. */
export interface ModelTier {
  stage: string;
  value: string;
}

export function isTier(value: unknown): value is RiskTier {
  return TIERS.some((tier) => tier === value);
}

function tierRank(tier: RiskTier): number {
  return TIERS.indexOf(tier);
}

function maxTier(...tiers: RiskTier[]): RiskTier {
  return tiers.reduce<RiskTier>(
    (a, b) => (tierRank(b) > tierRank(a) ? b : a),
    "low",
  );
}

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function strings(v: Json | undefined): string[] | undefined {
  return Array.isArray(v)
    ? v.filter((s): s is string => typeof s === "string" && s !== "")
    : undefined;
}

/** The factory's `x-ofs.risk`, with defaults. The shape is validated by the loader. */
export function riskConfig(factory: Pick<EffectiveFactory, "ext">): RiskConfig {
  const x = factory.ext["x-ofs"];
  const risk = isObject(x) && isObject(x["risk"]) ? x["risk"] : {};
  const rules: RiskRule[] = [];
  for (const raw of Array.isArray(risk["rules"]) ? risk["rules"] : []) {
    if (!isObject(raw) || !isTier(raw["tier"])) continue;
    const rule: RiskRule = { tier: raw["tier"] };
    const paths = strings(raw["paths"]);
    if (paths) rule.paths = paths;
    if (typeof raw["minDiffLines"] === "number")
      rule.minDiffLines = raw["minDiffLines"];
    if (typeof raw["testFilesChanged"] === "boolean")
      rule.testFilesChanged = raw["testFilesChanged"];
    rules.push(rule);
  }
  return {
    default: isTier(risk["default"]) ? risk["default"] : "medium",
    rules,
    testFiles: strings(risk["testFiles"]) ?? DEFAULT_TEST_FILES,
  };
}

/** Why a rule matches, or undefined when it does not. Every condition the rule sets must hold. */
export function ruleMatch(
  rule: DiffConditions,
  diff: DiffStats,
  testFiles: string[],
): string | undefined {
  const why: string[] = [];
  if (rule.paths !== undefined) {
    const hit = diff.files
      .map((f) => ({
        path: f.path,
        glob: matchesAny(f.path, rule.paths ?? []),
      }))
      .find((h) => h.glob !== undefined);
    if (!hit) return undefined;
    why.push(`${hit.path} matches ${hit.glob}`);
  }
  if (rule.minDiffLines !== undefined) {
    const lines = diff.files.reduce((n, f) => n + f.added + f.removed, 0);
    if (lines < rule.minDiffLines) return undefined;
    why.push(`${lines} changed lines >= ${rule.minDiffLines}`);
  }
  if (rule.testFilesChanged !== undefined) {
    const tests = diff.files.filter(
      (f) => matchesAny(f.path, testFiles) !== undefined,
    );
    if (tests.length > 0 !== rule.testFilesChanged) return undefined;
    why.push(
      rule.testFilesChanged
        ? `test files changed (${tests.map((t) => t.path).join(", ")})`
        : "no test file changed",
    );
  }
  return why.join("; ");
}

export interface RiskInput {
  config: RiskConfig;
  diff: DiffStats;
  /** The tier declared on the task, if any. */
  declared?: string | undefined;
  /** Every `x-risk` a model wrote in the task's accepted stage outputs, in log order. */
  model: ModelTier[];
}

export type RiskResult = Omit<PayloadMap["risk.computed"], "visit">;

/** The tier after the task's declared tier, and the declared value as given. */
interface DeclaredTier {
  tier: RiskTier;
  declaredTier: string | null;
}

/** The tier after the models' tiers, and the highest valid model tier (else the last one given). */
interface ModelTiers {
  tier: RiskTier;
  modelTier: string | null;
}

/** The tier declared on the task raises the tier, never lowers it. Adds its reason to `reasons`. */
function applyDeclaredTier(
  declared: string | undefined,
  mechanical: RiskTier,
  reasons: string[],
): DeclaredTier {
  let tier: RiskTier = mechanical;
  let declaredTier: string | null = null;
  if (declared !== undefined) {
    declaredTier = declared;
    if (!isTier(declared))
      reasons.push(
        `declared tier ${JSON.stringify(declared)} is not low, medium or high: ignored`,
      );
    else if (tierRank(declared) > tierRank(tier)) {
      reasons.push(`declared tier ${declared} raises the tier from ${tier}`);
      tier = declared;
    } else
      reasons.push(`declared tier ${declared} does not raise the tier ${tier}`);
  }
  return { tier, declaredTier };
}

/** Each model tier, in log order, raises the tier, never lowers it. Adds its reasons to `reasons`. */
function applyModelTiers(
  model: readonly ModelTier[],
  mechanical: RiskTier,
  current: RiskTier,
  reasons: string[],
): ModelTiers {
  let tier = current;
  let modelTier: string | null = null;
  for (const m of model) {
    if (!isTier(m.value)) {
      reasons.push(
        `model tier ${JSON.stringify(m.value)} from stage ${m.stage} is not low, medium or high: ignored`,
      );
      continue;
    }
    if (
      modelTier === null ||
      !isTier(modelTier) ||
      tierRank(m.value) > tierRank(modelTier)
    )
      modelTier = m.value;
    if (tierRank(m.value) < tierRank(mechanical)) {
      reasons.push(
        `model tier ${m.value} from stage ${m.stage} is lower than the mechanical tier ${mechanical}: ignored (a model may raise the tier, never lower it)`,
      );
    } else if (tierRank(m.value) > tierRank(tier)) {
      reasons.push(
        `model tier ${m.value} from stage ${m.stage} raises the tier from ${tier}`,
      );
      tier = m.value;
    }
  }
  if (modelTier === null && model.length > 0)
    modelTier = model[model.length - 1]?.value ?? null;
  return { tier, modelTier };
}

export function computeRisk(input: RiskInput): RiskResult {
  const reasons: string[] = [];
  const { config, diff } = input;
  if (!diff.available)
    reasons.push(
      "no git diff is available (the task has no git worktree): rules see no changed file",
    );
  let mechanical: RiskTier = config.default;
  let matched = false;
  config.rules.forEach((rule, i) => {
    const why = ruleMatch(rule, diff, config.testFiles);
    if (why === undefined) return;
    matched = true;
    reasons.push(`rule ${i + 1} (${rule.tier}) matched: ${why}`);
    mechanical = maxTier(mechanical, rule.tier);
  });
  if (!matched)
    reasons.push(`no rule matched: the factory default is ${config.default}`);
  else if (tierRank(config.default) > 0)
    reasons.push(`the factory default is ${config.default}`);

  const declared = applyDeclaredTier(input.declared, mechanical, reasons);
  const model = applyModelTiers(
    input.model,
    mechanical,
    declared.tier,
    reasons,
  );
  return {
    tier: model.tier,
    mechanicalTier: mechanical,
    declaredTier: declared.declaredTier,
    modelTier: model.modelTier,
    reasons,
  };
}
