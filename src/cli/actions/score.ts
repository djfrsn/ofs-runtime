/** The work of `ofs score`; `src/cli/commands/score.ts` declares the command. */
import type { ReviewIndependence } from "../../exec/events.js";
import {
  computeAgreement,
  findScorer,
  notWiredMeasureDeps,
  readHumanLabels,
  scoreTask,
  targetLabel,
  writeAgreement,
  type AgreementRecord,
  type MeasureDeps,
  type MeasureFactory,
  type ScoreResult,
  type ScoreTaskOptions,
} from "../../measure/index.js";
import { LookupError, storedTicket, taskNamed } from "../../runtime/records.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { taskName } from "../shared.js";

export interface ScoreFlags {
  /** The task, when it is given as a flag instead of the argument (`--task`). */
  task?: string;
  scorer?: string;
  factory?: string;
  ignoreSampling?: boolean;
  force?: boolean;
  json?: boolean;
}

/** The flags of `ofs score agreement`, as `optsWithGlobals` hands them over. */
export interface ScoreAgreementFlags {
  labels: string;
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

const pct = (v: number | null): string =>
  v === null ? "n/a" : `${Math.round(v * 100)}%`;

function scoreLine(r: ScoreResult): string {
  const head = `${r.scorer} on ${targetLabel(r.target)}`;
  const marker = r.validated ? "validated" : "unvalidated";
  switch (r.status) {
    case "scored":
    case "already-scored": {
      const again =
        r.status === "already-scored"
          ? " (already scored under this rubric; --force to score again)"
          : "";
      return `${head}: ${r.label} (score ${r.score}, ${r.passed ? "pass" : "fail"}, passing score ${r.passingScore}) [${marker}]${again}${r.reason ? `\n  reason: ${r.reason}` : ""}${judgeLines(r)}`;
    }
    case "not-sampled":
      return `${head}: not sampled (${r.reason ?? ""})`;
    case "failed":
      return `${head}: no score: ${r.reason ?? ""}`;
  }
}

function agreementText(r: AgreementRecord, file: string): string {
  const kappa = r.kappa === null ? "n/a" : r.kappa.toFixed(2);
  const lines = [
    `${r.scorer}: n=${r.n}, agreement ${pct(r.agreement)}, Cohen's kappa ${kappa}: ${r.validated ? "validated" : "unvalidated"}`,
    `  thresholds: n >= ${r.thresholds.minSamples}, agreement >= ${pct(r.thresholds.minAgreement)} (x-ofs.validation on the scorer)`,
  ];
  if (r.unmatched.length > 0)
    lines.push(
      `  no judge label under the current rubric for: ${r.unmatched.join(", ")}`,
    );
  lines.push(`  record: ${file}`);
  return lines.join("\n");
}

async function withFactory(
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
 * (`agreement`) can only be passed as a flag.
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
    io.stderr("error: ofs score needs a task (an argument or --task)\n");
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
      // What the result calls the task: its id with its key beside it, as every reader does.
      const label = taskName(taskId, storedTicket(f.store, taskId));
      const driver = f.createDriver({ kind: "judge" });
      try {
        const scoring: ScoreTaskOptions = {
          factory: f.factory,
          store: f.store,
          taskId,
          driver,
          actor: f.actor,
          checkouts: f.checkouts,
        };
        if (f.judges !== undefined) scoring.judges = f.judges;
        if (opts.scorer !== undefined) scoring.scorer = opts.scorer;
        if (opts.ignoreSampling) scoring.ignoreSampling = true;
        if (opts.force) scoring.force = true;
        if (f.defaultHarnessType !== undefined)
          scoring.defaultHarnessType = f.defaultHarnessType;
        const results = await scoreTask(scoring);
        if (opts.json) io.stdout(`${JSON.stringify(results, null, 2)}\n`);
        else if (results.length === 0)
          io.stdout(`no scorer applies to ${label}\n`);
        else {
          io.stdout(`${label}:\n`);
          for (const r of results) io.stdout(`${scoreLine(r)}\n`);
        }
        setExitCode(results.some((r) => r.status === "failed") ? 1 : 0);
      } finally {
        await driver.close();
      }
    },
  );
}

/** Compares human labels with the judge's and records whether the scorer is validated. */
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
      const record = computeAgreement({
        store: f.store,
        scorer,
        human: readHumanLabels(opts.labels),
      });
      const file = writeAgreement(f.store.paths, record);
      io.stdout(
        opts.json
          ? `${JSON.stringify(record, null, 2)}\n`
          : `${agreementText(record, file)}\n`,
      );
      setExitCode(0);
    },
  );
}
