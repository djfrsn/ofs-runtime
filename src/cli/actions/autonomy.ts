/** The work of `ofs autonomy`; `src/cli/commands/autonomy.ts` declares the command. */
import {
  autonomyRecord,
  policyGates,
  type AutonomyRecord,
  type PolicyGate,
} from "../../autonomy/record.js";
import {
  replayTasks,
  type ReplayInput,
  type ReplayRow,
} from "../../autonomy/replay.js";
import { assessmentText, voteText } from "../../autonomy/text.js";
import { describeError } from "../../harness/errors.js";
import type { MeasureDeps, MeasureFactory } from "../../measure/deps.js";
import { LookupError, storedTicket, taskNamed } from "../../runtime/records.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, taskName } from "../shared.js";

export interface AutonomyReplayFlags {
  judge?: boolean;
  factory?: string;
  json?: boolean;
}

export interface AutonomyRecordFlags {
  factory?: string;
  json?: boolean;
}

/** Opens the factory, runs `work` with its gates that have a policy, and closes it. */
async function withPolicies(
  context: CliContext,
  deps: MeasureDeps,
  selector: string | undefined,
  work: (f: MeasureFactory, gates: PolicyGate[]) => Promise<void> | void,
): Promise<void> {
  const { io, setExitCode } = context;
  let opened: MeasureFactory | undefined;
  try {
    opened = await deps.openFactory(selector);
    const gates = policyGates(opened.factory);
    if (gates.length === 0) {
      io.stderr(
        `no gate of factory ${opened.factory.name} has a policy (x-ofs.autonomy)\n`,
      );
      setExitCode(EXIT.failed);
      return;
    }
    await work(opened, gates);
    setExitCode(EXIT.ok);
  } catch (error) {
    io.stderr(`${describeError(error)}\n`);
    setExitCode(error instanceof LookupError ? EXIT.usage : EXIT.failed);
  } finally {
    await opened?.close();
  }
}

function replayLine(f: MeasureFactory, row: ReplayRow): string {
  const task = taskName(row.taskId, storedTicket(f.store, row.taskId));
  const said =
    row.result === "undecided" || row.decided === undefined
      ? "undecided: steps require and never ask for no person, and the judge was not asked"
      : assessmentText(row.result, row.decided);
  const votes = (row.votes ?? []).map((v) => `  ${voteText(v)}\n`);
  return `${task}, stage ${row.stage}, gate ${row.gate} (${row.gateId}): ${said}\n${votes.join("")}`;
}

/** Says what the policies as they are now make of past tasks; asks the judge only with `--judge`. */
export async function autonomyReplayAction(
  context: CliContext,
  deps: MeasureDeps,
  named: readonly string[],
  opts: AutonomyReplayFlags,
): Promise<void> {
  const { io } = context;
  await withPolicies(context, deps, opts.factory, async (f, gates) => {
    const tasks =
      named.length === 0
        ? f.store.listTasks()
        : named.map((name) => taskNamed(f.store, name, f.factory.name));
    const input: ReplayInput = {
      store: f.store,
      gates,
      checkouts: f.checkouts,
    };
    const driver =
      opts.judge === true ? f.createDriver({ kind: "judge" }) : undefined;
    if (driver !== undefined)
      input.judge = { driver, harnessType: f.defaultHarnessType };
    try {
      const rows = await replayTasks(input, tasks);
      if (opts.json === true) json(io, rows);
      else if (rows.length === 0)
        io.stdout("no task has opened a gate that has a policy\n");
      else for (const row of rows) io.stdout(replayLine(f, row));
    } finally {
      await driver?.close();
    }
  });
}

const percent = (share: number | null): string =>
  share === null ? "n/a" : `${(share * 100).toFixed(1)}%`;

function recordText(r: AutonomyRecord): string {
  const lines = [
    `stage ${r.stage}, gate ${r.gate}, policy ${r.judge} (sha256 ${r.policyDigest.slice(0, 12)}):`,
    `  labelled by a person: ${r.n} (no label: ${r.unlabelled})`,
    `  agreement: ${percent(r.agreement)}`,
    `  misses: ${r.misses} of ${r.noPerson} said to need no person (${percent(r.missRate)})`,
    `  thresholds: at least ${r.thresholds.minSamples} labelled, misses at most ${percent(r.thresholds.maxMissRate)}: ${r.meetsThresholds ? "met" : "not met"}`,
  ];
  if (r.void > 0)
    lines.push(
      `  void: ${r.void} assessments made under an earlier policy count for nothing`,
    );
  for (const s of r.samples.filter((sample) => sample.miss))
    lines.push(`  miss: task ${s.taskId}, gate ${s.gateId}`);
  return `${lines.join("\n")}\n`;
}

/** Prints the record of every gate's policy. */
export async function autonomyRecordAction(
  context: CliContext,
  deps: MeasureDeps,
  opts: AutonomyRecordFlags,
): Promise<void> {
  const { io } = context;
  await withPolicies(context, deps, opts.factory, (f, gates) => {
    const records = gates.map((at) => autonomyRecord(f.store, at));
    if (opts.json === true) json(io, records);
    else for (const record of records) io.stdout(recordText(record));
  });
}
