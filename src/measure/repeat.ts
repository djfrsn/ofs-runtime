/**
 * Does the judge agree with itself (docs/measure.md, "The same label twice")? Ten tasks a scorer
 * scored are judged a second time, each in a new conversation and by the model that judged it the
 * first time. A judge that answers differently has a rubric that does not tell it what to answer,
 * and labels given to such a scorer are wasted. It is a measurement and stops nothing.
 */
import { shortId } from "../exec/ids.js";
import { DEFAULT_HARNESS_TYPE } from "../resolve/effective.js";
import { labelSamples, targetKey, type LabelSample } from "./labels.js";
import { judgeTarget, targetLabel, type ScoreTaskOptions } from "./score.js";
import { MeasureError, type EffectiveScorer } from "./scorers.js";
import { isCurrent, talliesOf } from "./standing.js";
import { REPEAT_OF } from "./trust.js";

export interface RepeatPlan {
  /** The run the calls belong to: the last one when it was stopped before its end, else a new one. */
  run: string;
  /** What is judged again. */
  todo: LabelSample[];
  /** How many of the run were judged before. */
  done: number;
}

/** The newest verdict of each task, the newest task first. */
function newestByTask(samples: readonly LabelSample[]): LabelSample[] {
  const newest = new Map<string, LabelSample>();
  for (const sample of samples) {
    const known = newest.get(sample.taskId);
    if (known === undefined || sample.at >= known.at)
      newest.set(sample.taskId, sample);
  }
  return [...newest.values()].toSorted((a, b) =>
    a.at === b.at ? 0 : a.at < b.at ? 1 : -1,
  );
}

/** What `ofs score repeat` is going to do; it refuses a scorer with fewer than ten scored tasks. */
export function planRepeat(
  store: ScoreTaskOptions["store"],
  scorer: EffectiveScorer,
): RepeatPlan {
  const samples = newestByTask(labelSamples(store, scorer));
  if (samples.length < REPEAT_OF)
    throw new MeasureError(
      `scorer ${scorer.name} scored ${samples.length} ${samples.length === 1 ? "task" : "tasks"} as it is now, and ${REPEAT_OF} are needed to judge a second time: score more with \`ofs score <task> --scorer ${scorer.slug}\``,
    );
  const last = talliesOf(store)
    .get(scorer.slug)
    ?.repeats.findLast(({ source }) => isCurrent(scorer, source));
  if (last === undefined || last.same.size >= last.of)
    return { run: shortId("r"), todo: samples.slice(0, REPEAT_OF), done: 0 };
  const judged = new Set([...last.same.keys()].map((key) => key.split("/")[0]));
  return {
    run: last.run,
    todo: samples
      .filter(({ taskId }) => !judged.has(taskId))
      .slice(0, last.of - last.same.size),
    done: last.same.size,
  };
}

export interface RepeatOptions
  extends Pick<
    ScoreTaskOptions,
    "factory" | "store" | "driver" | "judges" | "checkouts" | "actor"
  > {
  scorer: EffectiveScorer;
  plan: RepeatPlan;
}

/** A call that gave no label; the run stays open for it. */
export interface RepeatFailure {
  key: string;
  reason: string;
}

/** Judges what the plan says, one after the other; each is written down as it is judged. */
export async function repeatScores(
  options: RepeatOptions,
): Promise<RepeatFailure[]> {
  const { scorer, plan, judges = [], ...rest } = options;
  const failures: RepeatFailure[] = [];
  for (const sample of plan.todo) {
    const { adapter = DEFAULT_HARNESS_TYPE, taskId, target, judge } = sample;
    const model = sample.askedModel;
    // The effort the machine's roles gave the first judge; a model the scorer names has none.
    const reasoningLevel =
      scorer.model === undefined
        ? judges.find((one) => one.adapter === adapter && one.model === model)
            ?.reasoningLevel
        : undefined;
    const chosen: Parameters<typeof judgeTarget>[0]["chosen"] = {
      adapter,
      model,
    };
    if (reasoningLevel !== undefined) chosen.reasoningLevel = reasoningLevel;
    const { outcome } = await judgeTarget({
      options: { ...rest, taskId },
      scorer,
      target,
      chosen,
      run: plan.run,
      written: ({ graded }) => ({
        repeated: {
          ...graded,
          run: plan.run,
          of: REPEAT_OF,
          first: sample.event,
          same: graded.label === judge.label,
        },
      }),
    });
    if (!outcome.ok)
      failures.push({
        key: `${taskId}/${targetKey(target)} (${targetLabel(target)})`,
        reason: outcome.reason,
      });
  }
  return failures;
}
