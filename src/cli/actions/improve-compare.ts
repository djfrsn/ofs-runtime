/**
 * The work of `ofs improve compare` and `ofs improve diff`; `src/cli/commands/improve.ts`
 * declares them. Both take a proposal's id alone and work from any folder: the factory, the
 * proposed factory and the repository are read from the proposal's record.
 */
import { rmSync, writeFileSync } from "node:fs";
import type { BenchPlan } from "../../exec/events/benchmark.js";
import { compareFiles } from "../../improve/bench-commands.js";
import { NoDiffError, proposalDiff } from "../../improve/diff.js";
import { findProposal, type FoundProposal } from "../../improve/find.js";
import { ImproveError } from "../../improve/record-write.js";
import { hasEnded } from "../../measure/bench-run.js";
import { renderMarkdown } from "../../measure/report.js";
import { readReport } from "../../measure/report-files.js";
import { personActor } from "../../runtime/actor.js";
import {
  benchFolder,
  findBenchRun,
  type BenchRunDetail,
} from "../../runtime/bench-read.js";
import {
  cancelBenchRun,
  planBenchRun,
  queuePlan,
} from "../../runtime/bench-queue.js";
import type { Runtime } from "../../runtime/runtime.js";
import { runText } from "../bench-text.js";
import { followBenchRun, runnerHint } from "../bench-wait.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { withRuntime } from "../shared.js";

export interface ImproveCompareFlags {
  suite?: string;
  factory?: string;
}

export interface ImproveDiffFlags {
  factory?: string;
}

const envOf = (context: CliContext) => context.options.env ?? process.env;

/** The branch of the proposed factory, which a refused proposal and one outside git do not have. */
function proposedBranch({ proposal }: FoundProposal): string {
  if (proposal.git !== undefined && proposal.state !== "refused")
    return proposal.git.branch;
  throw new ImproveError(
    proposal.state === "refused"
      ? `proposal ${proposal.id} was refused: it kept no proposed factory to compare`
      : `the factory of proposal ${proposal.id} is in no git repository, and a benchmark run is of one commit: there is nothing to compare`,
  );
}

/** The suites to compare on: the one asked for, or every suite the record names. */
function suitesOf({ proposal }: FoundProposal, asked?: string): string[] {
  const { suites, note } = proposal.bench;
  if (suites.length === 0)
    throw new ImproveError(
      `proposal ${proposal.id} has nothing to compare on: ${note ?? "its record names no benchmark suite"}`,
    );
  if (asked === undefined) return suites;
  if (!suites.includes(asked))
    throw new ImproveError(
      `proposal ${proposal.id} has no suite ${JSON.stringify(asked)}; its suites: ${suites.join(", ")}`,
    );
  return [asked];
}

/** One half of a comparison, queued: whose run it is and where its report goes. */
interface Half {
  title: string;
  queued: BenchRunDetail;
  out: string;
}

/**
 * Queues each suite twice, on the factory as it is and on the proposal's branch. Every plan is
 * made and checked before the first is queued, so nothing is spent on half of a comparison.
 */
async function queueHalves(
  runtime: Runtime,
  found: FoundProposal,
  suites: readonly string[],
): Promise<[Half, Half][]> {
  const { entry, folder, proposal } = found;
  const branch = proposedBranch(found);
  const planned: { suite: string; plans: [BenchPlan, BenchPlan] }[] = [];
  for (const suite of suites) {
    const current = await planBenchRun(runtime, entry, {
      suite,
      name: `${suite}, as it is`,
      halfOfTwo: true,
    });
    const proposed = await planBenchRun(runtime, entry, {
      suite,
      name: `${suite}, as ${proposal.id} proposes`,
      branch,
      halfOfTwo: true,
    });
    planned.push({ suite, plans: [current, proposed] });
  }
  const actor = personActor(runtime);
  const queue = (title: string, plan: BenchPlan, out: string): Half => ({
    title,
    queued: queuePlan(runtime, entry, plan, { actor }),
    out,
  });
  return planned.map(({ suite, plans: [current, proposed] }) => {
    const files = compareFiles(folder, suite);
    // Reports of an earlier compare are not left to be read as this one's.
    for (const file of [files.current, files.proposed])
      rmSync(file, { force: true });
    return [
      queue(
        `${suite}: the factory as it is (${entry.name})`,
        current,
        files.current,
      ),
      queue(
        `${suite}: the factory as proposed (${proposal.id})`,
        proposed,
        files.proposed,
      ),
    ];
  });
}

/** Waits for one half and writes its report beside the proposal; false when it did not succeed. */
async function finishHalf(
  runtime: Runtime,
  io: CliIO,
  { title, queued, out }: Half,
): Promise<boolean> {
  io.stderr(`${title}\n`);
  const { entry, run } = await followBenchRun(runtime, io, queued);
  const report = readReport(benchFolder(entry, runtime.env), run.runId);
  if (report !== undefined) {
    writeFileSync(out, renderMarkdown(report));
    io.stderr(`written: ${out}\n`);
  }
  if (run.reason !== undefined) io.stderr(`${run.reason}\n`);
  return run.status === "succeeded";
}

/** Cancels the run of a half; false when it is over already. */
function cancelHalf(
  runtime: Runtime,
  { queued: { entry, run } }: Half,
): boolean {
  const now = findBenchRun([entry], runtime.env, run.runId);
  if (hasEnded(now.run)) return false;
  cancelBenchRun(runtime, run.runId, personActor(runtime));
  return true;
}

/**
 * `ofs improve compare <proposal>`: the benchmark on the factory as it is and on the proposed
 * one, each suite's two reports written beside the proposal's record. The runs are queued and run
 * by `ofs start`; it is a person's command, as `ofs bench` is.
 */
export async function improveCompareAction(
  context: CliContext,
  id: string,
  opts: ImproveCompareFlags,
): Promise<void> {
  const { io } = context;
  await withRuntime(context, async (runtime) => {
    humanTerminal(
      context,
      runtime,
      "compare a factory proposal on a benchmark",
    );
    const found = findProposal(id, runtime.env, opts.factory);
    const halves = await queueHalves(
      runtime,
      found,
      suitesOf(found, opts.suite),
    );
    for (const { title, queued } of halves.flat())
      io.stderr(`${title}\n${runText(queued)}`);
    io.stderr(runnerHint(runtime));
    let worst: number = EXIT.ok;
    for (const [current, proposed] of halves) {
      if (!(await finishHalf(runtime, io, current))) {
        // Without the first half there is nothing to compare the second with: it is not spent.
        const how = cancelHalf(runtime, proposed)
          ? "so the run of the proposed one was cancelled"
          : "and the run of the proposed one was over already";
        io.stderr(`the factory as it is did not complete, ${how}\n`);
        worst = EXIT.failed;
      } else if (!(await finishHalf(runtime, io, proposed)))
        worst = EXIT.failed;
    }
    return worst;
  });
}

/** `ofs improve diff <proposal>`: prints the proposal's change. Read-only; anyone may run it. */
export async function improveDiffAction(
  context: CliContext,
  id: string,
  opts: ImproveDiffFlags,
): Promise<void> {
  try {
    const found = findProposal(id, envOf(context), opts.factory);
    context.io.stdout(
      await proposalDiff(found.proposal).catch((error: unknown) => {
        // The module that reads a change is also read by the control room, which loads nothing
        // that writes a record: here its error becomes the loop's own.
        throw error instanceof NoDiffError
          ? new ImproveError(error.message)
          : error;
      }),
    );
    context.setExitCode(EXIT.ok);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    context.setExitCode(reportError(context.io, error));
  }
}
