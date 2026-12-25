/**
 * When a scorer is trusted (docs/measure.md, "When a scorer is validated"). The rule alone, over
 * counts: it reads no log and no file, so every reader applies the same one.
 *
 * What counts are the tasks the judge failed. Nearly all work is good, so a judge that always says
 * "pass" agrees with a person nearly always; only its failures show whether it can tell.
 */
import type { LabelCounts, SideCount } from "./scorer-facts.js";
import type { ValidationThresholds } from "./scorers.js";

/** Labels a person must have given on tasks the judge failed. */
export const FAILED_NEEDED = 10;
/** How many tasks `ofs score repeat` has judged a second time, and how many must be the same. */
export const REPEAT_OF = 10;
export const SAME_NEEDED = 8;

/** `8 of 10`. */
export const ofWords = ({ n, agreed }: SideCount): string =>
  `${agreed} of ${n}`;

const percent = (share: number) => `${Math.round(share * 100)}%`;
const labels = (n: number) => `${n} more ${n === 1 ? "label" : "labels"}`;

/** What is missing for the scorer to be validated, in words; undefined when nothing is. */
export function missingFor(
  counts: LabelCounts,
  { minSamples, minAgreement }: ValidationThresholds,
): string | undefined {
  const { n, failed } = counts;
  const missing: string[] = [];
  if (n < minSamples)
    missing.push(`${labels(minSamples - n)} needed (${n} of ${minSamples})`);
  if (failed.n < FAILED_NEEDED)
    missing.push(
      `${labels(FAILED_NEEDED - failed.n)} needed on tasks the judge failed (${failed.n} of ${FAILED_NEEDED})`,
    );
  else if (failed.agreed / failed.n < minAgreement)
    missing.push(
      `you agree on ${ofWords(failed)} tasks the judge failed, and ${percent(minAgreement)} is needed`,
    );
  return missing.length === 0 ? undefined : missing.join("; ");
}

/** What stands in the place of a text of the judge. */
export const HIDDEN_TEXT = "(hidden until the scorer is validated)";

/** Why a judgement gave no score, without what the judge answered in the place of a label. */
export const failureWithoutAnswer = (reason: string): string =>
  reason.replace(/^(no valid label after \d+ judge turns): .*$/s, "$1");

/** Who judged, as an event's envelope names it. */
export interface JudgeNamed {
  adapter?: string | undefined;
  model?: string | undefined;
}

/**
 * The judge's model by one name: the model, or the adapter where it ran on the adapter's own
 * default. Undefined when neither is recorded: such a verdict cannot be tied to any record.
 */
export function judgeModelName({
  adapter,
  model,
}: JudgeNamed): string | undefined {
  if (model !== undefined && model !== "") return model;
  return adapter === undefined || adapter === ""
    ? undefined
    : `the default model of ${adapter}`;
}
