/**
 * The scorers of `GET /api/measure`: one row each, with its counts, its cost and the labels done;
 * and with its grades while it is validated, which is decided here from the factory's files, the
 * agreement record and the log, never from what a file claims.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { FactoryPaths } from "../../../exec/home.js";
import { covers } from "../../../measure/agreement.js";
import type { ScorerFacts } from "../../../measure/scorer-facts.js";
import type { EffectiveScorer } from "../../../measure/scorers.js";
import {
  costFacts,
  scorerFacts,
  standingOf,
} from "../../../measure/standing.js";
import { registeredScorers } from "../../../measure/veil.js";
import {
  emptyScorerTally,
  LAST_VERDICTS,
  startOfDay,
  type ScorerTally,
  type ScoreVerdict,
} from "../../../numbers/index.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type {
  FactoryRefView,
  ScorerGradesView,
  ScorerRowView,
} from "../api-types.js";
import type { UiContext } from "../context.js";
import type { MeasureFiles } from "../measure-files.js";
import { markOf, weeklyOf } from "../measure-index.js";
import { titled } from "./measure-tasks.js";

/** Where the records of a factory's scorers are. */
interface ScorersDir {
  entry: RegisteredFactory;
  ref: FactoryRefView;
  /** `factories/<id>`: the scorers' agreement records. */
  paths: FactoryPaths;
}

/** The factory whose files were read for this answer, and what they say. */
export interface Asked {
  id: string;
  files: MeasureFiles | undefined;
}

/** Scorer slugs that have a folder under `factories/<id>/scorers/`, agreement record or not. */
function scorerFolders(paths: FactoryPaths): string[] {
  try {
    return readdirSync(join(paths.dir, "scorers"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/** What is known of a scorer the factory's files do not have, or that cannot be read. */
function factsWithoutFile(tally: ScorerTally, reason: string): ScorerFacts {
  return {
    slug: tally.slug,
    name: tally.name,
    validated: false,
    reason,
    minSamples: 0,
    minAgreement: 0,
    labelled: 0,
    graded: tally.tasks.size,
    cost: costFacts(tally.cost),
    rubricUnclear: false,
  };
}

/** The verdicts a validated scorer's record covers, newest first. */
function gradesOf(verdicts: readonly ScoreVerdict[]): ScorerGradesView {
  const passed = verdicts.filter((one) => one.passed).length;
  return {
    verdicts: verdicts.length,
    passed,
    passRate: verdicts.length === 0 ? null : passed / verdicts.length,
    last: verdicts
      .slice(-LAST_VERDICTS)
      .toReversed()
      .map((one) => ({ ...one })),
  };
}

function scorerRow(
  dir: ScorersDir,
  tally: ScorerTally,
  scorers: readonly EffectiveScorer[] | undefined,
  today: number,
): ScorerRowView {
  /** The weeks with the count of tasks graded, and nothing of how. */
  const counted = () =>
    weeklyOf(
      tally.given.map(({ verdict }) => markOf(verdict)),
      today,
    );
  const scorer = scorers?.find(({ slug }) => slug === tally.slug);
  if (scorer === undefined)
    return {
      ...factsWithoutFile(
        tally,
        scorers === undefined
          ? "the factory's files cannot be read"
          : "the factory's files have no scorer of this name",
      ),
      factory: dir.ref,
      weekly: counted(),
    };
  const standing = standingOf(dir.paths, scorer, tally);
  const { validation } = standing;
  const row: ScorerRowView = {
    ...scorerFacts(scorer, standing),
    factory: dir.ref,
  };
  if (!validation.validated) {
    row.weekly = counted();
    return row;
  }
  const shown = tally.given
    .filter(({ source }) => covers(validation.record, source))
    .map(({ verdict }) => verdict);
  row.grades = gradesOf(shown);
  row.weekly = weeklyOf(
    shown.map((one) => ({ ...markOf(one), passed: one.passed })),
    today,
  );
  return row;
}

/** Every scorer of a factory by name: with a verdict, with a folder, or declared in its files. */
const slugsOf = (
  dir: ScorersDir,
  tallies: ReadonlyMap<string, ScorerTally>,
  declared: readonly string[],
) =>
  [
    ...new Set([...tallies.keys(), ...scorerFolders(dir.paths), ...declared]),
  ].toSorted();

/** The rows of one factory; `files` when its files were asked for. */
function rowsOf(
  ctx: UiContext,
  dir: ScorersDir,
  asked: Asked | undefined,
  today: number,
): ScorerRowView[] {
  // A factory registered but never run has no store and so no verdict; its folder may still hold
  // an agreement record, which is a scorer worth a row.
  const tallies: ReadonlyMap<string, ScorerTally> = ctx.home.tryStore(dir.entry)
    ? ctx.scores(dir.entry).scorers
    : new Map();
  const declared = asked?.files?.scorers;
  // Whether a scorer is validated depends on its rubric now, so every factory's files are read.
  const scorers = registeredScorers(dir.entry, ctx.home.env);
  return slugsOf(dir, tallies, [...(declared?.keys() ?? [])]).map((slug) => {
    const tally = tallies.get(slug) ?? emptyScorerTally(slug);
    const row = scorerRow(dir, tally, scorers, today);
    const config = declared?.get(slug);
    if (config !== undefined) row.config = config;
    if (asked !== undefined) titled(ctx, dir.entry, row);
    return row;
  });
}

/**
 * One row per scorer of every factory: the ones with verdicts and the ones with a record only;
 * and, of the factory whose files were read, the ones its files declare, scored or not.
 */
export function scorerRows(
  ctx: UiContext,
  dirs: readonly ScorersDir[],
  asked: Asked | undefined,
): ScorerRowView[] {
  const today = startOfDay(ctx.now(), ctx.offsetMinutes());
  return dirs.flatMap((dir) =>
    rowsOf(ctx, dir, asked?.id === dir.entry.id ? asked : undefined, today),
  );
}
