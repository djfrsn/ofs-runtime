/**
 * Records the labels of a person: one for one verdict of a scorer's judge (the label walk), or the
 * labels of a file (`ofs score agreement`). Both add to the same labels, and the agreement record
 * is computed from all of them, so a label given later counts as much as the first and cannot be
 * left out. The verdicts are given back when the walk is over and not before, so that a person
 * answers every sample first.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Actor } from "../exec/actor.js";
import type { Store } from "../exec/store.js";
import {
  computeAgreement,
  sameSide,
  scorerValidation,
  writeAgreement,
  type AgreementRecord,
} from "./agreement.js";
import {
  asLabelsFile,
  labelSamples,
  latestJudge,
  readLabels,
  walkState,
  type HumanLabel,
  type LabelSample,
  type LabelsRecord,
} from "./labels.js";
import { labelsFile } from "./paths.js";
import { MeasureError, type EffectiveScorer } from "./scorers.js";

interface Given {
  store: Store;
  scorer: EffectiveScorer;
  actor?: Actor | undefined;
  channel: string;
  now?: () => number;
}

export interface LabelInput extends Given {
  /** `<task>/<target>` of a verdict under the scorer's current rubric. */
  key: string;
  label: string;
}

/** What the judge said of a sample the person labelled, beside their own label. */
interface Compared {
  sample: LabelSample;
  label: string;
  /** Whether both are on the same side of the passing score. */
  agrees: boolean;
}

export interface Labelled {
  key: string;
  taskId: string;
  /** Every label under the current rubric, this one included. */
  record: LabelsRecord;
  /** How many of the labels have a verdict of the judge beside them. */
  n: number;
  /** How many samples of the walk still wait for a label. */
  left: number;
  /** There once the walk is over: the judge's verdict on every sample that has a label. */
  verdicts?: Compared[];
  /** There with the verdicts: the record as it was written. */
  agreement?: AgreementRecord;
}

/** A sample no verdict stands for: nothing to compare a label with. */
export class NoSuchSampleError extends MeasureError {}
/** A label the scorer does not define. */
export class NoSuchLabelError extends MeasureError {}

function checkLabel(scorer: EffectiveScorer, label: string): void {
  const values = scorer.labels.map((l) => l.value);
  if (!values.includes(label))
    throw new NoSuchLabelError(
      `label ${JSON.stringify(label)} is not defined by scorer ${scorer.name} (labels: ${values.join(", ")})`,
    );
}

function labelOf(input: Given, label: string): HumanLabel {
  const given: HumanLabel = {
    label,
    channel: input.channel,
    at: new Date((input.now ?? Date.now)()).toISOString(),
  };
  if (input.actor !== undefined) given.actor = input.actor;
  return given;
}

function writeLabels({ store, scorer }: Given, record: LabelsRecord): void {
  const file = labelsFile(store.paths, scorer.slug);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(tmp, file);
}

/** Computes the agreement record from `human` and writes it. */
function agree(input: Given, human: Record<string, string>): AgreementRecord {
  const { store, scorer } = input;
  const compare: Parameters<typeof computeAgreement>[0] = {
    store,
    scorer,
    human,
  };
  if (input.now !== undefined) compare.now = input.now;
  const agreement = computeAgreement(compare);
  writeAgreement(store.paths, agreement);
  return agreement;
}

export function recordLabel(input: LabelInput): Labelled {
  const { store, scorer, key, label } = input;
  checkLabel(scorer, label);
  const samples = labelSamples(store, scorer);
  const sample = samples.find((one) => one.key === key);
  if (sample === undefined)
    throw new NoSuchSampleError(
      `scorer ${scorer.name} has no verdict for ${key} under its current rubric: there is nothing to compare a label with`,
    );
  const record = readLabels(store.paths, scorer);
  record.labels[key] = labelOf(input, label);
  writeLabels(input, record);
  const { done, todo, over } = walkState(scorer, samples, record);
  const out: Labelled = {
    key,
    taskId: sample.taskId,
    record,
    n: done.length,
    left: todo.length,
  };
  // In the middle of a walk no record is written: a count that changes with one label says what the
  // judge said. Only that of a validated scorer is, because any label must be able to end its trust;
  // the answer says nothing of it before the walk is over.
  const { validated } = scorerValidation(
    store.paths,
    scorer,
    latestJudge(samples),
  );
  if (!over && !validated) return out;
  const agreement = agree(input, asLabelsFile(record));
  if (!over) return out;
  out.verdicts = done.map((one) => {
    const own = record.labels[one.key]?.label ?? "";
    return { sample: one, label: own, agrees: sameSide(scorer, own, one) };
  });
  out.agreement = agreement;
  return out;
}

/**
 * Adds the labels of a file to those there are, the file's winning where both have one, and
 * computes the agreement record from all. Without a file it is computed again from the labels there
 * are. A key of the file without a verdict is not kept: it is named in the record as unmatched.
 */
export function recordLabels(
  input: Given & { human: Record<string, string> },
): AgreementRecord {
  const { store, scorer, human } = input;
  // First, because it refuses what the file may not say, before anything is written.
  const { unmatched } = computeAgreement({ store, scorer, human });
  const samples = labelSamples(store, scorer);
  const record = readLabels(store.paths, scorer);
  for (const [key, label] of Object.entries(human)) {
    const sample = samples.find((one) => one.key === key || one.taskId === key);
    if (sample !== undefined) record.labels[sample.key] = labelOf(input, label);
  }
  if (Object.keys(human).length > 0) writeLabels(input, record);
  const kept = asLabelsFile(record);
  for (const key of unmatched) kept[key] ??= human[key] ?? "";
  return agree(input, kept);
}
