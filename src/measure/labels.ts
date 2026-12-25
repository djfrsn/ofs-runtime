/**
 * A person's labels for a scorer, given one sample at a time (the label walk of the control room),
 * and what there is to label. A sample is one verdict of the judge under the scorer's current
 * rubric, named `<task>/<target>` as a labels file names it. This module only reads; the write is
 * `label-write.ts`.
 *
 * The labels are kept beside the agreement record, in
 * `$OFS_HOME/factories/<id>/scorers/<slug>/labels.json`, each with who gave it, through which
 * channel and when. They are bound to the rubric they were given under: a record of another
 * rubric is read as no labels, as an agreement record of another rubric counts for nothing.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import type { Actor } from "../exec/actor.js";
import type { ScoreTarget } from "../exec/events.js";
import type { FactoryPaths } from "../exec/home.js";
import type { Store } from "../exec/store.js";
import { labelsFile } from "./paths.js";
import type { EffectiveScorer } from "./scorers.js";
import { FAILED_NEEDED, judgeModelName, type JudgeNamed } from "./trust.js";

/** One label a person gave. */
export interface HumanLabel {
  label: string;
  /** Who gave it; absent where the way in names no actor. */
  actor?: Actor;
  /** The way in, as a gate's answer records it: `control-room`. */
  channel: string;
  at: string;
}

export interface LabelsRecord {
  schemaVersion: 1;
  slug: string;
  /** The rubric the labels were given under. */
  rubricDigest: string;
  /** By `<task>/<target>`. */
  labels: Record<string, HumanLabel>;
}

const Stored = z.object({
  schemaVersion: z.literal(1),
  slug: z.string(),
  rubricDigest: z.string(),
  labels: z.record(
    z.string(),
    z.object({
      label: z.string(),
      actor: z
        .object({
          kind: z.enum(["person", "delegate", "agent", "runtime"]),
          name: z.string(),
          via: z.enum(["cli", "mcp", "control-room", "poll", "runtime"]),
        })
        .optional(),
      channel: z.string(),
      at: z.string(),
    }),
  ),
});

/** The labels given under the scorer's current rubric; none when there is no such record. */
export function readLabels(
  paths: FactoryPaths,
  scorer: Pick<EffectiveScorer, "slug" | "rubricDigest">,
): LabelsRecord {
  const empty: LabelsRecord = {
    schemaVersion: 1,
    slug: scorer.slug,
    rubricDigest: scorer.rubricDigest,
    labels: {},
  };
  let file: string;
  try {
    file = labelsFile(paths, scorer.slug);
  } catch {
    return empty;
  }
  if (!existsSync(file)) return empty;
  try {
    const stored = Stored.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (!stored.success || stored.data.rubricDigest !== scorer.rubricDigest)
      return empty;
    const labels: Record<string, HumanLabel> = {};
    for (const [key, one] of Object.entries(stored.data.labels)) {
      const { actor, ...rest } = one;
      labels[key] = actor === undefined ? rest : { ...rest, actor };
    }
    return { ...empty, labels };
  } catch {
    return empty;
  }
}

/** One thing to label: a verdict of the judge under the current rubric. */
export interface LabelSample {
  /** `<task>/<target>`, the key of a labels file. */
  key: string;
  taskId: string;
  target: ScoreTarget;
  /** The id of the `score.recorded`. */
  event: string;
  /** Who judged, and that model by its name in an agreement record. */
  adapter?: string;
  model: string;
  /** The model as the judge was asked with it: empty for the default of its adapter. */
  askedModel: string;
  at: string;
  /** What the judge said. Not shown before the walk the sample is in is over. */
  judge: { label: string; score: number; passed: boolean; reason: string };
}

/** The name of a target in a key: the worker or stage, `task` for the whole task. */
export const targetKey = (target: ScoreTarget) => target.name ?? "task";

/** What of a scorer says which verdicts are its judge's as it is now. */
export type JudgeNow = Pick<
  EffectiveScorer,
  "slug" | "rubricDigest" | "passingScore" | "model"
>;

/**
 * The judge's latest verdict per task and target, of the judge as it is now: under the scorer's
 * current rubric and, when the scorer names its model, by that model.
 */
export function labelSamples(store: Store, scorer: JudgeNow): LabelSample[] {
  const latest = new Map<string, LabelSample>();
  for (const e of store.allEvents()) {
    if (
      e.type !== "score.recorded" ||
      e.payload.slug !== scorer.slug ||
      e.payload.rubricDigest !== scorer.rubricDigest
    )
      continue;
    const model = judgeModelName(e);
    if (model === undefined) continue;
    if (scorer.model !== undefined && model !== scorer.model) continue;
    const key = `${e.taskId}/${targetKey(e.payload.target)}`;
    const { label, score, reason } = e.payload;
    const sample: LabelSample = {
      key,
      taskId: e.taskId,
      target: e.payload.target,
      event: e.id,
      model,
      askedModel: e.model ?? "",
      at: e.time,
      judge: { label, score, passed: score >= scorer.passingScore, reason },
    };
    if (e.adapter !== undefined) sample.adapter = e.adapter;
    latest.set(key, sample);
  }
  return [...latest.values()];
}

/** Who gave the newest of the verdicts. */
export const latestJudge = (
  samples: readonly LabelSample[],
): JudgeNamed | undefined =>
  samples.reduce<LabelSample | undefined>(
    (last, one) => (last === undefined || one.at >= last.at ? one : last),
    undefined,
  );

/** An order that says nothing of the verdict: by a hash of the scorer and the key. */
const place = (slug: string, key: string) =>
  createHash("sha256").update(`${slug}\n${key}`).digest("hex");

type Scored = Pick<LabelSample, "key" | "judge">;
const failedOf = <T extends Scored>(samples: readonly T[]) =>
  samples.filter(({ judge }) => !judge.passed);
const passedOf = <T extends Scored>(samples: readonly T[]) =>
  samples.filter(({ judge }) => judge.passed);

/**
 * The samples a person is asked to label, in the order they are asked: as many as the scorer's
 * validation needs (`minSamples`, and at least ten the judge failed and as many it passed), half
 * of each kind where there are that many. `labelled` are the keys that have a label, the first
 * given first; they are always part of the walk.
 *
 * When the first walk is full and held fewer failed tasks than validation needs, failed ones scored
 * since are asked for, with as many passed ones, so that being asked again does not say what the
 * judge said. The choice and the order follow a hash of the key: they are the same on every reading.
 */
export function walkOf(
  scorer: Pick<EffectiveScorer, "slug" | "validation">,
  samples: readonly LabelSample[],
  labelled: readonly string[],
): LabelSample[] {
  const ordered = samples
    .map((sample) => ({ sample, at: place(scorer.slug, sample.key) }))
    .toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map(({ sample }) => sample);
  const known = new Map(ordered.map((sample) => [sample.key, sample]));
  const done = labelled.flatMap((key) => known.get(key) ?? []);
  const chosen = new Set(done.map(({ key }) => key));
  const waiting = ordered.filter(({ key }) => !chosen.has(key));
  const half = Math.max(
    FAILED_NEEDED,
    Math.ceil(scorer.validation.minSamples / 2),
  );
  const want = 2 * half;
  const choose = (from: readonly LabelSample[], count: number) => {
    for (const { key } of from.slice(0, Math.max(0, count))) chosen.add(key);
  };
  if (done.length < want) {
    // Each kind up to its half first, then whatever is left, up to the number wanted.
    const room = want - done.length;
    const fails = Math.min(room, half - failedOf(done).length);
    choose(failedOf(waiting), fails);
    choose(
      passedOf(waiting),
      Math.min(want - chosen.size, half - passedOf(done).length),
    );
    choose(
      waiting.filter(({ key }) => !chosen.has(key)),
      want - chosen.size,
    );
  } else {
    const later = done.slice(want);
    const missing = FAILED_NEEDED - failedOf(done.slice(0, want)).length;
    const asked = Math.min(
      missing,
      failedOf(later).length + failedOf(waiting).length,
    );
    choose(failedOf(waiting), asked - failedOf(later).length);
    choose(passedOf(waiting), asked - passedOf(later).length);
  }
  return ordered.filter(({ key }) => chosen.has(key));
}

/** Where a person is in the walk of a scorer. */
export interface WalkState {
  walk: LabelSample[];
  /** The samples of a current verdict that have a label, the first given first. */
  done: LabelSample[];
  /** Those of the walk that have none, in the order they are asked. */
  todo: LabelSample[];
  /** Other samples without a label: they may be labelled once the walk is over. */
  later: LabelSample[];
  /** Nothing waits and there are the labels a validation needs: the verdicts may be told. */
  over: boolean;
}

export function walkState(
  scorer: Pick<EffectiveScorer, "slug" | "validation">,
  samples: readonly LabelSample[],
  { labels }: Pick<LabelsRecord, "labels">,
): WalkState {
  const byKey = new Map(samples.map((sample) => [sample.key, sample]));
  // The file keeps the order the labels were first given in, also when one is given again.
  const done = Object.keys(labels).flatMap((key) => byKey.get(key) ?? []);
  const walk = walkOf(
    scorer,
    samples,
    done.map(({ key }) => key),
  );
  const asked = new Set(walk.map(({ key }) => key));
  const todo = walk.filter(({ key }) => !(key in labels));
  return {
    walk,
    done,
    todo,
    later: samples
      .filter(({ key }) => !asked.has(key))
      .toSorted((a, b) =>
        place(scorer.slug, a.key) < place(scorer.slug, b.key) ? -1 : 1,
      ),
    over: todo.length === 0 && done.length >= scorer.validation.minSamples,
  };
}

/** The labels as a labels file has them: the key and the label, nothing else. */
export const asLabelsFile = (record: LabelsRecord): Record<string, string> =>
  Object.fromEntries(
    Object.entries(record.labels).map(([key, { label }]) => [key, label]),
  );
