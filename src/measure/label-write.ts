/**
 * Records one label of a person for one verdict of a scorer's judge, and, once there are as many
 * as the scorer's validation needs, the agreement record, through the two functions
 * `ofs score agreement` calls (`computeAgreement`, `writeAgreement`). The verdict is given back
 * only here, after the label is written, so the person answers first.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Actor } from "../exec/actor.js";
import type { Store } from "../exec/store.js";
import {
  computeAgreement,
  writeAgreement,
  type AgreementRecord,
} from "./agreement.js";
import {
  asLabelsFile,
  labelSamples,
  readLabels,
  type HumanLabel,
  type LabelSample,
  type LabelsRecord,
} from "./labels.js";
import { labelsFile } from "./paths.js";
import { MeasureError, type EffectiveScorer } from "./scorers.js";

export interface LabelInput {
  store: Store;
  scorer: EffectiveScorer;
  /** `<task>/<target>` of a verdict under the scorer's current rubric. */
  key: string;
  label: string;
  actor?: Actor | undefined;
  channel: string;
  now?: () => number;
}

export interface Labelled {
  /** The sample, with what the judge said of it. */
  sample: LabelSample;
  /** Every label under the current rubric, this one included. */
  record: LabelsRecord;
  /** How many of the labels have a verdict of the judge beside them. */
  n: number;
  /** There once `n` reached the scorer's `minSamples`: the record as it was written. */
  agreement?: AgreementRecord;
}

/** A sample no verdict stands for: nothing to compare a label with. */
export class NoSuchSampleError extends MeasureError {}
/** A label the scorer does not define. */
export class NoSuchLabelError extends MeasureError {}

export function recordLabel(input: LabelInput): Labelled {
  const { store, scorer, key, label } = input;
  const values = scorer.labels.map((l) => l.value);
  if (!values.includes(label))
    throw new NoSuchLabelError(
      `label ${JSON.stringify(label)} is not defined by scorer ${scorer.name} (labels: ${values.join(", ")})`,
    );
  const samples = labelSamples(store, scorer);
  const sample = samples.find((one) => one.key === key);
  if (sample === undefined)
    throw new NoSuchSampleError(
      `scorer ${scorer.name} has no verdict for ${key} under its current rubric: there is nothing to compare a label with`,
    );
  const record = readLabels(store.paths, scorer);
  const given: HumanLabel = {
    label,
    channel: input.channel,
    at: new Date((input.now ?? Date.now)()).toISOString(),
  };
  if (input.actor !== undefined) given.actor = input.actor;
  record.labels[key] = given;
  const file = labelsFile(store.paths, scorer.slug);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(tmp, file);
  const known = new Set(samples.map((one) => one.key));
  const n = Object.keys(record.labels).filter((k) => known.has(k)).length;
  const out: Labelled = { sample, record, n };
  if (n >= scorer.validation.minSamples) {
    const compare: Parameters<typeof computeAgreement>[0] = {
      store,
      scorer,
      human: asLabelsFile(record),
    };
    if (input.now !== undefined) compare.now = input.now;
    out.agreement = computeAgreement(compare);
    writeAgreement(store.paths, out.agreement);
  }
  return out;
}
