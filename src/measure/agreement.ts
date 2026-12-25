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
import { labelSamples, targetKey, type LabelSample } from "./labels.js";
import {
  labelScore,
  MeasureError,
  type EffectiveScorer,
  type ValidationThresholds,
} from "./scorers.js";
import { judgeModelName, missingFor, type JudgeNamed } from "./trust.js";
import type { LabelCounts, SideCount } from "./scorer-facts.js";

/**
 * Validation of a scorer: an LLM judge counts as a measurement only after it agrees with human
 * labels on the tasks it failed (`trust.ts` has the rule). The record is computed here from the
 * labels and the judge's verdicts, and stored next to the factory's state.
 */

interface AgreementPair {
  /** `<task>` or `<task>/<target>` as written in the labels file. */
  key: string;
  human: string;
  judge: string;
  /** The judge's model. */
  model: string;
  judgePassed: boolean;
  /** Whether both labels are on the same side of the passing score. */
  agrees: boolean;
}

export interface AgreementRecord extends LabelCounts {
  schemaVersion: 2;
  scorer: string;
  slug: string;
  /** The rubric the judge labels were made under. Editing the rubric or labels invalidates the record. */
  rubricDigest: string;
  /** What the judge read (`judge-reads.ts`); absent in a record from before it read the change. */
  judgeReads?: number;
  /** What a label's score had to reach to pass: it says which side a label is on. */
  passingScore: number;
  /** The models that judged, each with how many of the pairs. */
  models: Array<{ model: string; n: number }>;
  /** Share of pairs where the judge chose the very label of the human, in [0, 1]. It decides nothing. Null when n is 0. */
  agreement: number | null;
  /** Cohen's kappa. Null when it is undefined (n is 0, or chance agreement is 1). */
  kappa: number | null;
  thresholds: ValidationThresholds;
  validated: boolean;
  computedAt: string;
  pairs: AgreementPair[];
  /** Keys of the labels with no verdict of the judge as it is now. */
  unmatched: string[];
}

export type ValidationStatus =
  | { validated: true; record: AgreementRecord }
  /** `record` is there when it is on the judge as it is now, and does not meet the rule. */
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

/** The judge's verdicts by task, then by target. */
function byTask(samples: readonly LabelSample[]) {
  const out = new Map<string, Map<string, LabelSample>>();
  for (const sample of samples) {
    const targets = out.get(sample.taskId) ?? new Map<string, LabelSample>();
    targets.set(targetKey(sample.target), sample);
    out.set(sample.taskId, targets);
  }
  return out;
}

const countOf = (pairs: readonly AgreementPair[]): SideCount => ({
  n: pairs.length,
  agreed: pairs.filter(({ agrees }) => agrees).length,
});

/** How many of the pairs each model judged, in the order they are first met. */
function modelsOf(pairs: readonly AgreementPair[]) {
  const counts = new Map<string, number>();
  for (const { model } of pairs)
    counts.set(model, (counts.get(model) ?? 0) + 1);
  return [...counts].map(([model, n]) => ({ model, n }));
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
  const judged = byTask(labelSamples(input.store, scorer));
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
    let sample: LabelSample | undefined;
    if (slash >= 0) {
      sample = targets?.get(key.slice(slash + 1));
    } else if (targets && targets.size > 1) {
      throw new MeasureError(
        `task ${task} has ${targets.size} scores of ${scorer.name} (${[...targets.keys()].join(", ")}); label them as ${task}/<target>`,
      );
    } else if (targets) {
      sample = [...targets.values()][0];
    }
    if (sample === undefined) unmatched.push(key);
    else
      pairs.push({
        key,
        human: label,
        judge: sample.judge.label,
        model: sample.model,
        judgePassed: sample.judge.passed,
        agrees: sameSide(scorer, label, sample),
      });
  }
  const n = pairs.length;
  const thresholds = scorer.validation;
  const counts: LabelCounts = {
    n,
    failed: countOf(pairs.filter((p) => !p.judgePassed)),
    passed: countOf(pairs.filter((p) => p.judgePassed)),
  };
  return {
    schemaVersion: 2,
    scorer: scorer.name,
    slug: scorer.slug,
    rubricDigest: scorer.rubricDigest,
    judgeReads: JUDGE_READS,
    passingScore: scorer.passingScore,
    models: modelsOf(pairs),
    ...counts,
    agreement:
      n === 0 ? null : pairs.filter((p) => p.human === p.judge).length / n,
    kappa: cohensKappa(pairs, values),
    thresholds,
    validated: missingFor(counts, thresholds) === undefined,
    computedAt: new Date((input.now ?? Date.now)()).toISOString(),
    pairs,
    unmatched,
  };
}

/** Whether a person's label is on the judge's side of the passing score. */
export const sameSide = (
  scorer: Pick<EffectiveScorer, "labels" | "passingScore">,
  label: string,
  { judge }: Pick<LabelSample, "judge">,
): boolean =>
  (labelScore(scorer, label) ?? Number.NaN) >= scorer.passingScore ===
  judge.passed;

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

const Side = z.object({ n: z.number(), agreed: z.number() });

/** A stored record, as far as the rule needs it; another tool may have written the file. */
const Stored = z.object({
  schemaVersion: z.literal(2),
  scorer: z.string(),
  slug: z.string(),
  rubricDigest: z.string(),
  judgeReads: z.number().optional(),
  passingScore: z.number(),
  models: z.array(z.object({ model: z.string(), n: z.number() })),
  n: z.number(),
  failed: Side,
  passed: Side,
  agreement: z.number().nullable(),
  kappa: z.number().nullable(),
  thresholds: z.object({ minSamples: z.number(), minAgreement: z.number() }),
  validated: z.boolean(),
  computedAt: z.string(),
  pairs: z.array(
    z.object({
      key: z.string(),
      human: z.string(),
      judge: z.string(),
      model: z.string(),
      judgePassed: z.boolean(),
      agrees: z.boolean(),
    }),
  ),
  unmatched: z.array(z.string()),
});

/** The stored record; `none` without a file, `old` for one from before the rule or unreadable. */
function readAgreement(
  paths: FactoryPaths,
  slug: string,
): AgreementRecord | "none" | "old" {
  let file: string;
  try {
    file = agreementFile(paths, slug);
  } catch {
    // A slug that is no folder's name has no record.
    return "none";
  }
  if (!existsSync(file)) return "none";
  try {
    const stored = Stored.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (!stored.success) return "old";
    const { judgeReads, ...record } = stored.data;
    return judgeReads === undefined ? record : { ...record, judgeReads };
  } catch {
    return "old";
  }
}

/** What of the judge changed since the record was made; undefined when nothing did. */
function changedSince(
  record: AgreementRecord,
  scorer: EffectiveScorer,
  latest: JudgeNamed | undefined,
): string | undefined {
  if (record.judgeReads !== JUDGE_READS)
    return "what the judge reads changed since the agreement record";
  if (record.rubricDigest !== scorer.rubricDigest)
    return "the rubric or labels changed since the agreement record";
  if (record.passingScore !== scorer.passingScore)
    return "the passing score changed since the agreement record";
  const known = record.models.map(({ model }) => model);
  // A named model must be the only one of the record: its labels are then all on that model.
  const now =
    scorer.model ?? (latest === undefined ? undefined : judgeModelName(latest));
  const same =
    scorer.model === undefined
      ? latest === undefined || (now !== undefined && known.includes(now))
      : known.every((model) => model === scorer.model);
  return same || known.length === 0
    ? undefined
    : `the judge's model changed since the agreement record (now ${now ?? "not recorded"}; the labels are on ${known.join(", ")})`;
}

/**
 * Whether the scorer is validated now: a record for the judge as it is that meets the rule. The
 * record's own `validated` decides nothing. `latest` is who gave the scorer's newest verdict, for
 * a scorer whose model the runtime picks for each task.
 */
export function scorerValidation(
  paths: FactoryPaths,
  scorer: EffectiveScorer,
  latest?: JudgeNamed,
): ValidationStatus {
  const record = readAgreement(paths, scorer.slug);
  if (record === "none")
    return {
      validated: false,
      reason:
        "no agreement record yet: label tasks it scored in the control room, or run `ofs score agreement`",
    };
  if (record === "old")
    return {
      validated: false,
      reason:
        "the agreement record is from before agreement was counted on the tasks the judge failed: run `ofs score agreement` again",
    };
  const changed = changedSince(record, scorer, latest);
  if (changed !== undefined) return { validated: false, reason: changed };
  const reason = missingFor(record, scorer.validation);
  return reason === undefined
    ? { validated: true, record }
    : { validated: false, reason, record };
}

/** Whether a record that validates its scorer covers a verdict: the same rubric, a model it knows. */
export function covers(
  record: AgreementRecord,
  verdict: JudgeNamed & { rubricDigest?: string | undefined },
): boolean {
  const model = judgeModelName(verdict);
  return (
    verdict.rubricDigest === record.rubricDigest &&
    record.models.some((known) => known.model === model)
  );
}
