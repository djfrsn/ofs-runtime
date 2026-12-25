import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import type { FactoryPaths } from "../exec/home.js";
import { describeError } from "../harness/errors.js";
import type { Store } from "../exec/store.js";
import { JUDGE_READS } from "./judge-reads.js";
import { agreementFile } from "./paths.js";
import {
  MeasureError,
  type EffectiveScorer,
  type ValidationThresholds,
} from "./scorers.js";

/**
 * Validation of a scorer: an LLM judge counts as a measurement only after it agrees with human
 * labels. `ofs score agreement` compares human labels with the judge's labels for the same tasks
 * and stores the result next to the factory's state.
 */

interface AgreementPair {
  /** `<task>` or `<task>/<target>` as written in the labels file. */
  key: string;
  human: string;
  judge: string;
}

export interface AgreementRecord {
  schemaVersion: 1;
  scorer: string;
  slug: string;
  /** The rubric the judge labels were made under. Editing the rubric or labels invalidates the record. */
  rubricDigest: string;
  /** What the judge read (`judge-reads.ts`); absent in a record from before it read the change. */
  judgeReads?: number;
  n: number;
  /** Share of pairs where the judge chose the human's label, in [0, 1]. Null when n is 0. */
  agreement: number | null;
  /** Cohen's kappa. Null when it is undefined (n is 0, or chance agreement is 1). */
  kappa: number | null;
  thresholds: ValidationThresholds;
  validated: boolean;
  computedAt: string;
  pairs: AgreementPair[];
  /** Keys of the labels file with no judge label under the current rubric. */
  unmatched: string[];
}

export type ValidationStatus =
  | { validated: true; record: AgreementRecord }
  | { validated: false; reason: string; record?: AgreementRecord };

/** A labels file: a mapping of keys to values; each value must be a non-empty label. */
const LabelsFile = z.record(z.string(), z.unknown());
const Label = z.string().trim().min(1);

/** Reads a human labels file: a YAML or JSON mapping of task ids (or `<task>/<target>`) to labels. */
export function readHumanLabels(file: string) {
  let data: unknown;
  try {
    data = parseYaml(readFileSync(file, "utf8"));
  } catch (error) {
    throw new MeasureError(
      `cannot read the labels file: ${describeError(error)}`,
    );
  }
  const mapping = LabelsFile.safeParse(data);
  if (!mapping.success) {
    throw new MeasureError(
      "the labels file must be a mapping of task ids to labels",
    );
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(mapping.data)) {
    const label = Label.safeParse(value);
    if (!label.success)
      throw new MeasureError(`label of ${key} must be a non-empty string`);
    out[key] = label.data;
  }
  return out;
}

/** Cohen's kappa of two label sequences over `categories`. Null when undefined. */
export function cohensKappa(
  pairs: ReadonlyArray<{ human: string; judge: string }>,
  categories: readonly string[],
): number | null {
  const n = pairs.length;
  if (n === 0) return null;
  const observed = pairs.filter((p) => p.human === p.judge).length / n;
  let expected = 0;
  for (const c of categories) {
    const h = pairs.filter((p) => p.human === c).length / n;
    const j = pairs.filter((p) => p.judge === c).length / n;
    expected += h * j;
  }
  if (Math.abs(1 - expected) < 1e-12) return null;
  return (observed - expected) / (1 - expected);
}

/**
 * The judge's latest label per `<task>/<target>` for this scorer, counting only scores made under
 * the scorer's current rubric.
 */
function judgeLabels(
  store: Store,
  scorer: EffectiveScorer,
): Map<string, Map<string, string>> {
  const byTask = new Map<string, Map<string, string>>();
  for (const e of store.allEvents()) {
    if (
      e.type !== "score.recorded" ||
      e.payload.slug !== scorer.slug ||
      e.payload.rubricDigest !== scorer.rubricDigest
    )
      continue;
    const targets = byTask.get(e.taskId) ?? new Map<string, string>();
    targets.set(e.payload.target.name ?? "task", e.payload.label);
    byTask.set(e.taskId, targets);
  }
  return byTask;
}

export function computeAgreement(input: {
  store: Store;
  scorer: EffectiveScorer;
  human: Record<string, string>;
  now?: () => number;
}): AgreementRecord {
  const { scorer, human } = input;
  const values = scorer.labels.map((l) => l.value);
  const unknown = Object.entries(human).filter(
    ([, label]) => !values.includes(label),
  );
  if (unknown.length > 0) {
    throw new MeasureError(
      `labels not defined by scorer ${scorer.name}: ${unknown.map(([k, l]) => `${k}: ${l}`).join(", ")} (labels: ${values.join(", ")})`,
    );
  }
  const judged = judgeLabels(input.store, scorer);
  const pairs: AgreementPair[] = [];
  const unmatched: string[] = [];
  // Code unit order, as `sort()` without a comparator.
  const entries = Object.entries(human).toSorted(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  for (const [key, label] of entries) {
    const slash = key.indexOf("/");
    const task = slash >= 0 ? key.slice(0, slash) : key;
    const targets = judged.get(task);
    let judge: string | undefined;
    if (slash >= 0) {
      judge = targets?.get(key.slice(slash + 1));
    } else if (targets && targets.size > 1) {
      throw new MeasureError(
        `task ${task} has ${targets.size} scores of ${scorer.name} (${[...targets.keys()].join(", ")}); label them as ${task}/<target>`,
      );
    } else if (targets) {
      judge = [...targets.values()][0];
    }
    if (judge === undefined) unmatched.push(key);
    else pairs.push({ key, human: label, judge });
  }
  const n = pairs.length;
  const agreement =
    n === 0 ? null : pairs.filter((p) => p.human === p.judge).length / n;
  const thresholds = scorer.validation;
  return {
    schemaVersion: 1,
    scorer: scorer.name,
    slug: scorer.slug,
    rubricDigest: scorer.rubricDigest,
    judgeReads: JUDGE_READS,
    n,
    agreement,
    kappa: cohensKappa(pairs, values),
    thresholds,
    validated: meetsThresholds(n, agreement, thresholds),
    computedAt: new Date((input.now ?? Date.now)()).toISOString(),
    pairs,
    unmatched,
  };
}

function meetsThresholds(
  n: number,
  agreement: number | null,
  t: ValidationThresholds,
): boolean {
  return agreement !== null && n >= t.minSamples && agreement >= t.minAgreement;
}

export function writeAgreement(
  paths: FactoryPaths,
  record: AgreementRecord,
): string {
  const file = agreementFile(paths, record.slug);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(tmp, file);
  return file;
}

function readAgreement(
  paths: FactoryPaths,
  slug: string,
): AgreementRecord | undefined {
  const file = agreementFile(paths, slug);
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as AgreementRecord;
  } catch {
    return undefined;
  }
}

/** Whether the scorer's judge is validated now: a record for the current rubric that meets the thresholds. */
export function scorerValidation(
  paths: FactoryPaths,
  scorer: EffectiveScorer,
): ValidationStatus {
  const record = readAgreement(paths, scorer.slug);
  if (!record)
    return {
      validated: false,
      reason: "no agreement record (run `ofs score agreement`)",
    };
  if (record.judgeReads !== JUDGE_READS) {
    return {
      validated: false,
      reason: "what the judge reads changed since the agreement record",
      record,
    };
  }
  if (record.rubricDigest !== scorer.rubricDigest) {
    return {
      validated: false,
      reason: "the rubric or labels changed since the agreement record",
      record,
    };
  }
  if (!meetsThresholds(record.n, record.agreement, scorer.validation)) {
    const pct =
      record.agreement === null
        ? "n/a"
        : `${(record.agreement * 100).toFixed(0)}%`;
    return {
      validated: false,
      reason: `agreement ${pct} on n=${record.n} is below the thresholds (n >= ${scorer.validation.minSamples}, agreement >= ${(scorer.validation.minAgreement * 100).toFixed(0)}%)`,
      record,
    };
  }
  return { validated: true, record };
}
