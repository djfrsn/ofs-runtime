/** The work of `ofs score`; `src/cli/commands/score.ts` declares the command. */
import type { ReviewIndependence } from "../../exec/events.js";
import type { Store } from "../../exec/store.js";
import {
  effectiveScorers,
  findScorer,
  notWiredMeasureDeps,
  readHumanLabels,
  scoreTask,
  targetLabel,
  type AgreementRecord,
  type MeasureDeps,
  type MeasureFactory,
  type ScoreResult,
  type ScoreTaskOptions,
} from "../../measure/index.js";
import { recordLabels } from "../../measure/label-write.js";
import { agreementFile } from "../../measure/paths.js";
import { agreementFacts, costFacts } from "../../measure/standing.js";
import {
  FAILED_NEEDED,
  failureWithoutAnswer,
  missingFor,
  ofWords,
} from "../../measure/trust.js";
import { GradeVeil } from "../../measure/veil.js";
import { LookupError, storedTicket, taskNamed } from "../../runtime/records.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { oldSpelling } from "../old-spelling.js";
import { taskName } from "../shared.js";

export interface ScoreFlags {
  /** The task by the old spelling, `--task`. */
  task?: string;
  scorer?: string;
  factory?: string;
  force?: boolean;
  json?: boolean;
}

/** The flags of `ofs score list` and `ofs score repeat`. */
export interface ScoreListFlags {
  factory?: string;
  json?: boolean;
}

/** The flags of `ofs score agreement`, as `optsWithGlobals` hands them over. */
export interface ScoreAgreementFlags {
  labels?: string;
  factory?: string;
  json?: boolean;
}

/** The judge's model against the one that did the work, in words. */
const JUDGED_BY = {
  "different-family": "another company's model than the one that did the work",
  "different-model":
    "another model of the same company as the one that did the work",
  "same-model-new-session": "the same model that did the work",
} satisfies Record<ReviewIndependence, string>;

/** Who judged, and whether the code was there to read; nothing for a score that does not say. */
function judgeLines({ judge, code }: ScoreResult): string {
  const lines: string[] = [];
  if (judge !== undefined)
    lines.push(
      `judge: ${judge.adapter}/${judge.model}, ${JUDGED_BY[judge.independence]}`,
    );
  if (code?.given === false)
    lines.push(`the code was not read: ${code.reason}`);
  return lines.map((line) => `\n  ${line}`).join("");
}

/**
 * The result as it may be printed. The grade of a scorer that is not validated is left out; in its
 * place are the tasks it graded, their cost and the labels done.
 */
export function printable(result: ScoreResult, veil: GradeVeil) {
  if (result.validated || result.status === "not-sampled") return result;
  const {
    label: _label,
    score: _score,
    passed: _passed,
    reason,
    validation,
    ...rest
  } = result;
  const why = validation.validated ? "" : validation.reason;
  const { graded, labelled, needs } = veil.inPlace(result.slug, why);
  return {
    ...rest,
    // Why there is no grade is said; what the judge answered in its place is not. A field that is
    // undefined is not printed.
    reason:
      result.status === "failed"
        ? failureWithoutAnswer(reason ?? "")
        : undefined,
    // Without the record, which names the judge's label of every task a person labelled.
    validation: { validated: false, reason: why },
    hidden: {
      graded,
      labelled,
      needs,
      cost: costFacts(veil.tally(result.slug).cost),
    },
  };
}

/** What is said of a scorer in the place of a grade. */
function hiddenLines(r: ScoreResult, veil: GradeVeil): string {
  const why = r.validation.validated ? "" : r.validation.reason;
  const { graded, labelled, needs, cost } = veil.inPlace(r.slug, why);
  return `\n  not validated: ${why}\n  ${graded} ${graded === 1 ? "task" : "tasks"} graded, ${cost}, ${labelled} of ${needs} labels done`;
}

const pct = (v: number | null): string =>
  v === null ? "n/a" : `${Math.round(v * 100)}%`;

/** One result in words; with `veil`, what is said in the place of a hidden grade too. */
export function scoreLine(r: ScoreResult, veil?: GradeVeil): string {
  const head = `${r.scorer} on ${targetLabel(r.target)}`;
  switch (r.status) {
    case "scored":
    case "already-scored": {
      const again =
        r.status === "already-scored"
          ? " (already scored under this rubric; --force to score again)"
          : "";
      if (!r.validated)
        return `${head}: graded; the grade is hidden until the scorer is validated${again}${veil === undefined ? "" : hiddenLines(r, veil)}${judgeLines(r)}`;
      return `${head}: ${r.label} (score ${r.score}, ${r.passed ? "pass" : "fail"}, passing score ${r.passingScore}) [validated]${again}${r.reason ? `\n  reason: ${r.reason}` : ""}${judgeLines(r)}`;
    }
    case "not-sampled":
      return `${head}: not sampled (${r.reason ?? ""})`;
    case "failed":
      return `${head}: no score: ${r.validated ? (r.reason ?? "") : failureWithoutAnswer(r.reason ?? "")}`;
  }
}

function agreementText(r: AgreementRecord, file: string): string {
  const missing = missingFor(r, r.thresholds);
  const standing =
    missing === undefined ? "validated" : `not validated: ${missing}`;
  const kappa = r.kappa === null ? "n/a" : r.kappa.toFixed(2);
  const lines = [
    `${r.scorer}: ${standing}`,
    `  you agree on ${ofWords(r.failed)} tasks the judge failed (this decides) and on ${ofWords(r.passed)} it passed`,
    `  the very same label on ${pct(r.agreement)} of ${r.n}, Cohen's kappa ${kappa} (reported only)`,
    `  judged by ${r.models.length === 0 ? "no model yet" : r.models.map(({ model, n }) => `${model} (${n})`).join(", ")}`,
    `  needed: ${r.thresholds.minSamples} labels, ${FAILED_NEEDED} of them on tasks the judge failed, and agreement on ${pct(r.thresholds.minAgreement)} of these (x-ofs.validation on the scorer)`,
  ];
  if (r.unmatched.length > 0)
    lines.push(
      `  no judge label under the current rubric for: ${r.unmatched.join(", ")}`,
    );
  lines.push(`  record: ${file}`);
  return lines.join("\n");
}

export async function withFactory(
  io: CliIO,
  setExitCode: (code: number) => void,
  deps: MeasureDeps,
  selector: string | undefined,
  fn: (f: MeasureFactory) => Promise<void>,
): Promise<void> {
  let opened: MeasureFactory | undefined;
  try {
    opened = await deps.openFactory(selector);
    await fn(opened);
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    // A task this factory does not have, or a ticket key several of its tasks carry, is a usage
    // error as it is everywhere else: exit 2 (docs/cli.md, decision 403).
    setExitCode(error instanceof LookupError ? EXIT.usage : EXIT.failed);
  } finally {
    await opened?.close();
  }
}

/**
 * Scores a finished task with the factory's scorers (LLM judges). The task is the argument, or
 * `--task` when it is given: a ticket key this command reads as a subcommand of its own
 * (`list`, `agreement`, `repeat`, `last`) can only be passed as a flag.
 */
export async function scoreAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  task: string | undefined,
  opts: ScoreFlags,
): Promise<void> {
  const { io, setExitCode } = context;
  const named = opts.task ?? task;
  if (named === undefined) {
    io.stderr("error: ofs score needs a task: ofs score <task>\n");
    setExitCode(EXIT.usage);
    return;
  }
  // Two names for one task would score whichever the command picked: say so instead.
  if (task !== undefined && opts.task !== undefined) {
    io.stderr(
      `error: ofs score takes the task once, as the argument or as --task, not both (${task} and ${opts.task})\n`,
    );
    setExitCode(EXIT.usage);
    return;
  }
  await withFactory(
    io,
    setExitCode,
    deps ?? notWiredMeasureDeps,
    opts.factory,
    async (f) => {
      // A task id, or a ticket key only one task of this factory carries (decision 403).
      const taskId = taskNamed(f.store, named, f.factory.name).id;
      if (opts.task !== undefined)
        oldSpelling(io, "ofs score --task", `ofs score ${taskId}`);
      // What the result calls the task: its id with its key beside it, as every reader does.
      const label = taskName(taskId, storedTicket(f.store, taskId));
      const driver = f.createDriver({ kind: "judge" });
      try {
        const scoring = scoringOf(f, driver, taskId);
        if (opts.scorer !== undefined) scoring.scorer = opts.scorer;
        // A person asked for this task: `samplingRate` is for scoring nobody asked for.
        scoring.ignoreSampling = true;
        if (opts.force) scoring.force = true;
        const results = await scoreTask(scoring);
        const veil = veilOf(f.store, f.factory);
        if (opts.json)
          io.stdout(
            `${JSON.stringify(
              results.map((r) => printable(r, veil)),
              null,
              2,
            )}\n`,
          );
        else if (results.length === 0)
          io.stdout(`no scorer applies to ${label}\n`);
        else {
          io.stdout(`${label}:\n`);
          for (const r of results) io.stdout(`${scoreLine(r, veil)}\n`);
        }
        setExitCode(results.some((r) => r.status === "failed") ? 1 : 0);
      } finally {
        await driver.close();
      }
    },
  );
}

/** What scoring a task of the opened factory takes, before any flag. */
export function scoringOf(
  f: MeasureFactory,
  driver: ScoreTaskOptions["driver"],
  taskId: string,
): ScoreTaskOptions {
  const scoring: ScoreTaskOptions = {
    factory: f.factory,
    store: f.store,
    taskId,
    driver,
    actor: f.actor,
    checkouts: f.checkouts,
  };
  if (f.judges !== undefined) scoring.judges = f.judges;
  if (f.defaultHarnessType !== undefined)
    scoring.defaultHarnessType = f.defaultHarnessType;
  return scoring;
}

export const veilOf = (store: Store, factory: MeasureFactory["factory"]) =>
  new GradeVeil(store, effectiveScorers(factory));

/**
 * Adds the labels of a file to those there are, compares all with the judge's, and records whether
 * the scorer is validated.
 */
export async function scoreAgreementAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  selector: string,
  opts: ScoreAgreementFlags,
): Promise<void> {
  const { io, setExitCode } = context;
  await withFactory(
    io,
    setExitCode,
    deps ?? notWiredMeasureDeps,
    opts.factory,
    async (f) => {
      const scorer = findScorer(f.factory, selector);
      const record = recordLabels({
        store: f.store,
        scorer,
        human: opts.labels === undefined ? {} : readHumanLabels(opts.labels),
        actor: f.actor,
        channel: "cli",
      });
      const file = agreementFile(f.store.paths, record.slug);
      const { validated, thresholds, unmatched } = record;
      // The pairs name the judge's label of every task: only a validated scorer's are printed.
      const said = validated
        ? record
        : {
            scorer: record.scorer,
            slug: record.slug,
            validated,
            reason: missingFor(record, thresholds),
            ...agreementFacts(record),
            thresholds,
            unmatched,
          };
      io.stdout(
        opts.json
          ? `${JSON.stringify(said, null, 2)}\n`
          : `${agreementText(record, file)}\n`,
      );
      setExitCode(0);
    },
  );
}
