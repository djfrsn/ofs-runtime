/**
 * The work of `ofs score list` and `ofs score repeat`, which say of a scorer what may be said at
 * any time; `src/cli/commands/score.ts` declares both.
 */
import {
  effectiveScorers,
  findScorer,
  notWiredMeasureDeps,
  type EffectiveScorer,
  type MeasureDeps,
  type MeasureFactory,
} from "../../measure/index.js";
import {
  planRepeat,
  repeatScores,
  type RepeatOptions,
} from "../../measure/repeat.js";
import {
  costWords,
  rubricUnclear,
  scorerFacts,
  standingOf,
  talliesOf,
  type ScorerStanding,
} from "../../measure/standing.js";
import type { SameTwice } from "../../measure/scorer-facts.js";
import { ofWords, REPEAT_OF, SAME_NEEDED } from "../../measure/trust.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withFactory, type ScoreListFlags } from "./score.js";

const UNCLEAR = `the rubric is unclear: the judge gave the same label on fewer than ${SAME_NEEDED} of ${REPEAT_OF} tasks. Change the rubric before anybody labels`;

/** `the same label twice on 9 of 10 tasks`, and that a run was stopped before its end. */
const sameWords = ({ same, n, of }: SameTwice): string =>
  `the same label twice on ${same} of ${n} ${n === 1 ? "task" : "tasks"}${n < of ? ` (stopped after ${n} of ${of}; run ofs score repeat again to go on)` : ""}`;

export function standingLines(
  scorer: EffectiveScorer,
  standing: ScorerStanding,
): string {
  const { validation, sameTwice, graded, labelled, needs, cost } = standing;
  const { record } = validation;
  const beside =
    record === undefined
      ? ""
      : `you agree on ${ofWords(record.failed)} tasks the judge failed and on ${ofWords(record.passed)} it passed`;
  const lines = [
    validation.validated
      ? `${scorer.slug} (${scorer.name}): validated, ${beside}`
      : `${scorer.slug} (${scorer.name}): not validated: ${validation.reason}`,
  ];
  if (!validation.validated && record !== undefined) lines.push(`  ${beside}`);
  if (sameTwice !== undefined) lines.push(`  ${sameWords(sameTwice)}`);
  if (rubricUnclear(sameTwice)) lines.push(`  ${UNCLEAR}`);
  lines.push(
    `  ${graded} ${graded === 1 ? "task" : "tasks"} graded, ${costWords(cost)}, ${labelled} of ${needs} labels done`,
  );
  return lines.join("\n");
}

/** Every scorer of the factory's files with its standing; no grade of one that is not validated. */
export function scoreListAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  opts: ScoreListFlags,
): Promise<void> {
  const { io, setExitCode } = context;
  return withFactory(
    io,
    setExitCode,
    deps ?? notWiredMeasureDeps,
    opts.factory,
    async (f) => {
      const tallies = talliesOf(f.store);
      const all = effectiveScorers(f.factory).map((scorer) => ({
        scorer,
        standing: standingOf(f.store.paths, scorer, tallies.get(scorer.slug)),
      }));
      if (opts.json)
        io.stdout(
          `${JSON.stringify(
            all.map(({ scorer, standing }) => scorerFacts(scorer, standing)),
            null,
            2,
          )}\n`,
        );
      else if (all.length === 0)
        io.stdout(`${f.factory.name} has no scorers\n`);
      else
        for (const { scorer, standing } of all)
          io.stdout(`${standingLines(scorer, standing)}\n`);
      setExitCode(EXIT.ok);
    },
  );
}

/** The judge is asked again; what is printed before the first call goes to stderr with `--json`. */
async function repeat(
  { io }: CliContext,
  f: MeasureFactory,
  selector: string,
  json: boolean,
): Promise<number> {
  const scorer = findScorer(f.factory, selector);
  const standing = () =>
    standingOf(f.store.paths, scorer, talliesOf(f.store).get(scorer.slug));
  const plan = planRepeat(f.store, scorer);
  const say = json ? io.stderr : io.stdout;
  const more =
    plan.done === 0
      ? ""
      : `, the ones left of a run that was stopped after ${plan.done}`;
  say(
    `${scorer.name}: ${plan.todo.length} judge ${plan.todo.length === 1 ? "call" : "calls"}${more} (more when an answer has to be asked for again). So far: ${costWords(standing().cost)}\n`,
  );
  const driver = f.createDriver({ kind: "judge" });
  try {
    const options: RepeatOptions = {
      factory: f.factory,
      store: f.store,
      driver,
      scorer,
      plan,
      checkouts: f.checkouts,
      actor: f.actor,
    };
    if (f.judges !== undefined) options.judges = f.judges;
    const failures = await repeatScores(options);
    const now = standing();
    if (json)
      io.stdout(
        `${JSON.stringify({ ...scorerFacts(scorer, now), failures }, null, 2)}\n`,
      );
    else {
      if (now.sameTwice !== undefined)
        io.stdout(`${sameWords(now.sameTwice)}\n`);
      if (rubricUnclear(now.sameTwice)) io.stdout(`${UNCLEAR}\n`);
      for (const { key, reason } of failures)
        io.stdout(`no label for ${key}: ${reason}\n`);
    }
    return failures.length === 0 ? EXIT.ok : EXIT.failed;
  } finally {
    await driver.close();
  }
}

/** Judges ten scored tasks a second time and says how often the label was the same. */
export function scoreRepeatAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  selector: string,
  opts: ScoreListFlags,
): Promise<void> {
  return withFactory(
    context.io,
    context.setExitCode,
    deps ?? notWiredMeasureDeps,
    opts.factory,
    async (f) => {
      context.setExitCode(
        await repeat(context, f, selector, opts.json === true),
      );
    },
  );
}
