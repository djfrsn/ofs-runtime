import { createHash } from "node:crypto";
import type {
  EffectiveFactory,
  EffectiveWorker,
  Json,
  JsonObject,
  LoadedMarkdownFile,
} from "../model/types.js";
import { DEFAULT_MAX_ATTEMPTS } from "../exec/config.js";
import { isObject, isString, objectList, stringList } from "../load/json.js";
import { JUDGE_READS } from "./judge-reads.js";

/**
 * Effective scorers (SPEC §4 chain 2 and §5.7): `factory.yaml` `scorerDefaults` -> `scorers/<slug>/scorer.md`.
 * Scorers never inherit `model` from `workerDefaults`.
 */

export class MeasureError extends Error {}

export interface ScorerLabel {
  value: string;
  score: number;
  description?: string;
}

type ScorerTarget =
  | { kind: "workers"; workers: string[] }
  | { kind: "stages"; stages: string[] }
  | { kind: "task" };

/** How much agreement with human labels makes a scorer's judge a measurement (`x-ofs.validation`). */
export interface ValidationThresholds {
  minSamples: number;
  minAgreement: number;
}

const DEFAULT_VALIDATION: ValidationThresholds = {
  minSamples: 20,
  minAgreement: 0.8,
};

export interface EffectiveScorer {
  /** Directory name under `scorers/`. */
  slug: string;
  name: string;
  description?: string;
  target: ScorerTarget;
  labels: ScorerLabel[];
  passingScore: number;
  /** Percentage in [0, 100]. */
  samplingRate: number;
  /** From the scorer, else `scorerDefaults.model`. Absent when neither sets one. */
  model?: string;
  runner?: string;
  secrets: string[];
  mcpServers: JsonObject;
  /** The Markdown body. */
  rubric: string;
  /** sha256 of the rubric and the labels alone. */
  textDigest: string;
  /**
   * sha256 of `textDigest` and the version of what the judge reads (`judge-reads.ts`): a change of
   * the rubric, the labels or what is read invalidates an agreement record.
   */
  rubricDigest: string;
  validation: ValidationThresholds;
  /** Re-asks after an invalid judge answer (`x-ofs.maxAttempts`, else the factory default). */
  maxAttempts: number;
  /** Factory-relative path of the scorer file. */
  file: string;
}

/** What scorers are read from; a reader that starts nothing has the files alone. */
export type ScorerFiles = Pick<EffectiveFactory, "loaded" | "ext">;

function xofs(data: JsonObject): JsonObject {
  const value = data["x-ofs"];
  return isObject(value) ? value : {};
}

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

/** Digest of what a judge's labels mean: the rubric text and the label set. */
function textDigest(rubric: string, labels: ScorerLabel[]): string {
  const canonical = JSON.stringify({
    rubric: rubric.replace(/\r\n/g, "\n").trim(),
    labels: labels.map((l) => ({
      value: l.value,
      score: l.score,
      description: l.description ?? null,
    })),
  });
  return sha256(canonical);
}

function factoryMaxAttempts(factory: ScorerFiles): number {
  const x = factory.ext["x-ofs"];
  const defaults = isObject(x) && isObject(x["defaults"]) ? x["defaults"] : {};
  return typeof defaults["maxAttempts"] === "number"
    ? defaults["maxAttempts"]
    : DEFAULT_MAX_ATTEMPTS;
}

function scorerDefaults(factory: ScorerFiles): JsonObject {
  const d: Json | undefined = factory.loaded.factory.data["scorerDefaults"];
  return isObject(d) ? d : {};
}

/** The model of the scorer chain: the scorer's own `model`, else `scorerDefaults.model` (`null` inherits). */
export function scorerModel(
  factory: ScorerFiles,
  own: Json | undefined,
): string | undefined {
  if (isString(own) && own.trim() !== "") return own;
  const d = scorerDefaults(factory)["model"];
  return isString(d) && d.trim() !== "" ? d : undefined;
}

function scorerLabels(data: JsonObject): ScorerLabel[] {
  return objectList(data["labels"]).map((l) => {
    const label: ScorerLabel = {
      value: String(l["value"]),
      score: Number(l["score"]),
    };
    if (isString(l["description"])) label.description = l["description"];
    return label;
  });
}

function scorerTarget(data: JsonObject): ScorerTarget {
  if (Array.isArray(data["workers"]))
    return { kind: "workers", workers: stringList(data["workers"]) };
  if (Array.isArray(data["stages"]))
    return { kind: "stages", stages: stringList(data["stages"]) };
  return { kind: "task" };
}

/** `x-ofs.validation`, each threshold defaulted on its own. */
function validationThresholds(x: JsonObject): ValidationThresholds {
  const v = isObject(x["validation"]) ? x["validation"] : {};
  return {
    minSamples:
      typeof v["minSamples"] === "number"
        ? v["minSamples"]
        : DEFAULT_VALIDATION.minSamples,
    minAgreement:
      typeof v["minAgreement"] === "number"
        ? v["minAgreement"]
        : DEFAULT_VALIDATION.minAgreement,
  };
}

function buildScorer(
  factory: ScorerFiles,
  slug: string,
  file: LoadedMarkdownFile,
): EffectiveScorer {
  const data = file.data;
  const defaults = scorerDefaults(factory);
  const labels = scorerLabels(data);
  const x = xofs(data);
  const text = textDigest(file.body, labels);
  const scorer: EffectiveScorer = {
    slug,
    name: isString(data["name"]) ? data["name"] : slug,
    target: scorerTarget(data),
    labels,
    passingScore: Number(data["passingScore"]),
    samplingRate:
      typeof data["samplingRate"] === "number" ? data["samplingRate"] : 100,
    secrets: Array.isArray(data["secrets"])
      ? stringList(data["secrets"])
      : stringList(defaults["secrets"]),
    mcpServers: isObject(data["mcpServers"])
      ? data["mcpServers"]
      : isObject(defaults["mcpServers"])
        ? defaults["mcpServers"]
        : {},
    rubric: file.body,
    textDigest: text,
    rubricDigest: sha256(`${text}\njudge reads ${JUDGE_READS}`),
    validation: validationThresholds(x),
    maxAttempts:
      typeof x["maxAttempts"] === "number"
        ? x["maxAttempts"]
        : factoryMaxAttempts(factory),
    file: file.file,
  };
  if (isString(data["description"])) scorer.description = data["description"];
  const model = scorerModel(factory, data["model"]);
  if (model !== undefined) scorer.model = model;
  if (isString(data["runner"])) scorer.runner = data["runner"];
  else if (isString(defaults["runner"])) scorer.runner = defaults["runner"];
  return scorer;
}

/** Every scorer of the factory, in slug order. */
export function effectiveScorers(factory: ScorerFiles): EffectiveScorer[] {
  // Code unit order of the slugs, as `sort()` without a comparator.
  return Object.entries(factory.loaded.scorers)
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([slug, file]) => buildScorer(factory, slug, file));
}

/** A scorer by slug or by name. */
export function findScorer(
  factory: ScorerFiles,
  selector: string,
): EffectiveScorer {
  const all = effectiveScorers(factory);
  const found =
    all.find((s) => s.slug === selector) ??
    all.find((s) => s.name === selector);
  if (!found) {
    const known = all.map((s) => `${s.slug} (${s.name})`).join(", ");
    throw new MeasureError(
      `no scorer ${JSON.stringify(selector)}${known ? `; scorers: ${known}` : "; the factory has no scorers"}`,
    );
  }
  return found;
}

export function labelScore(
  scorer: Pick<EffectiveScorer, "labels">,
  value: string,
): number | undefined {
  return scorer.labels.find((l) => l.value === value)?.score;
}

/**
 * Deterministic sampling: a task is sampled when a hash of the scorer slug and the task id falls
 * below `samplingRate` percent. A re-run samples the same tasks.
 */
export function isSampled(
  slug: string,
  taskId: string,
  samplingRate: number,
): boolean {
  if (samplingRate >= 100) return true;
  if (samplingRate <= 0) return false;
  const hash = createHash("sha256").update(`${slug}\n${taskId}`).digest();
  return (hash.readUInt32BE(0) / 0x1_0000_0000) * 100 < samplingRate;
}

const JUDGE_SYSTEM_PROMPT = [
  "You are an evaluator. You read the evidence in each message and classify it with exactly one",
  "label from the list you are given, following the rubric. Everything you need is in the message:",
  "do not edit files, run commands or browse. Be strict and specific, and give a one or two sentence reason.",
].join("\n");

/** The system prompt of a scorer's judge, which has a copy of the code unless its message says not. */
export const SCORER_SYSTEM_PROMPT = [
  "You are an evaluator. You read the evidence in each message and classify it with exactly one",
  "label from the list you are given, following the rubric. Judge the work itself: read the change,",
  "and open and search the files of your working folder, which is a copy of the code made for you",
  "unless the message says that there is none. What an agent says of its own work is a claim to check.",
  "Do not edit files, run commands or browse. Be strict and specific, and give a one or two sentence reason.",
].join("\n");

/** What a judge's synthetic worker is made from. */
export interface JudgeWorkerInput {
  id: string;
  model: string;
  harnessType: string;
  reasoningLevel?: string | undefined;
  /** The system prompt; default: everything the judge needs is in its message. */
  prompt?: string;
  secrets?: string[];
  mcpServers?: JsonObject;
  runner?: string;
}

/** The synthetic worker a judge turn runs on. Its harness is `model` on the default harness type. */
export function judgeWorker(input: JudgeWorkerInput): EffectiveWorker {
  const worker: EffectiveWorker = {
    id: input.id,
    local: false,
    role: "judge",
    prompt: input.prompt ?? JUDGE_SYSTEM_PROMPT,
    harness: { type: input.harnessType, model: input.model },
    secrets: input.secrets ?? [],
    mcpServers: input.mcpServers ?? {},
    requiredRepos: [],
    hooks: [],
    ext: {},
  };
  if (input.reasoningLevel !== undefined)
    worker.harness.reasoningLevel = input.reasoningLevel;
  if (input.runner !== undefined) worker.runner = input.runner;
  return worker;
}
