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
  /** What the judge said. Never shown before the person's own label is recorded. */
  judge: { label: string; score: number; passed: boolean; reason: string };
}

/** The name of a target in a key: the worker or stage, `task` for the whole task. */
export const targetKey = (target: ScoreTarget) => target.name ?? "task";

/** The judge's latest verdict per task and target, under the scorer's current rubric. */
export function labelSamples(
  store: Store,
  scorer: Pick<EffectiveScorer, "slug" | "rubricDigest">,
): LabelSample[] {
  const latest = new Map<string, LabelSample>();
  for (const e of store.allEvents()) {
    if (
      e.type !== "score.recorded" ||
      e.payload.slug !== scorer.slug ||
      e.payload.rubricDigest !== scorer.rubricDigest
    )
      continue;
    const key = `${e.taskId}/${targetKey(e.payload.target)}`;
    const { label, score, passed, reason } = e.payload;
    latest.set(key, {
      key,
      taskId: e.taskId,
      target: e.payload.target,
      judge: { label, score, passed, reason },
    });
  }
  return [...latest.values()];
}

/** An order that says nothing of the verdict: by a hash of the scorer and the key. */
const place = (slug: string, key: string) =>
  createHash("sha256").update(`${slug}\n${key}`).digest("hex");

/**
 * The samples a person is asked to label, in the order they are asked: as many as the scorer's
 * validation needs (`minSamples`), half of them verdicts that failed and half that passed where
 * there are that many of each, so the agreement is not measured on one kind alone. The choice and
 * the order follow a hash of the key, so they are the same on every reading, and the order tells
 * nothing of what the judge said. A sample that already has a label is always part of the walk.
 */
export function walkOf(
  scorer: Pick<EffectiveScorer, "slug" | "validation">,
  samples: readonly LabelSample[],
  labelled: ReadonlySet<string>,
): LabelSample[] {
  const ordered = samples
    .map((sample) => ({ sample, at: place(scorer.slug, sample.key) }))
    .toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map(({ sample }) => sample);
  const chosen = new Set(
    ordered.filter(({ key }) => labelled.has(key)).map(({ key }) => key),
  );
  const want = scorer.validation.minSamples;
  const half = Math.ceil(want / 2);
  const count = (passed: boolean) =>
    ordered.filter((s) => chosen.has(s.key) && s.judge.passed === passed)
      .length;
  // Each kind up to its half first, then whatever is left, up to the number wanted.
  for (const passed of [false, true]) {
    let have = count(passed);
    for (const sample of ordered) {
      if (have >= half || chosen.size >= want) break;
      if (chosen.has(sample.key) || sample.judge.passed !== passed) continue;
      chosen.add(sample.key);
      have += 1;
    }
  }
  for (const sample of ordered) {
    if (chosen.size >= want) break;
    chosen.add(sample.key);
  }
  return ordered.filter(({ key }) => chosen.has(key));
}

/** The labels as a labels file has them: the key and the label, nothing else. */
export const asLabelsFile = (record: LabelsRecord): Record<string, string> =>
  Object.fromEntries(
    Object.entries(record.labels).map(([key, { label }]) => [key, label]),
  );
