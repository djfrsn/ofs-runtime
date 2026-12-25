import { mkdtempSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Actor } from "../exec/actor.js";
import { newEvent, type EventType, type PayloadMap } from "../exec/events.js";
import type { TaskCheck } from "../exec/events/benchmark.js";
import { shortId } from "../exec/ids.js";
import type { ChangedFile } from "../proof/checkout.js";
import { faultsOf } from "../proof/faults.js";
import { matchesAny } from "../review/glob.js";
import { riskConfig } from "../review/risk.js";
import { pidAlive } from "../runtime/machine.js";
import {
  realChange,
  writeRealChange,
  type RealChange,
  type RealPart,
} from "./real-change.js";
import type { BenchTask } from "./suite.js";
import { findNames, nameLine, namesNotTold } from "./task-names.js";
import { gradeChange, type ExamFile, type Grade } from "./trial-exam.js";
import { trialRequest } from "./trial-request.js";
import { isPartial, runTrialSetup, type SetupAsk } from "./trial-setup.js";
import { TrialWorkspace } from "./trial-workspace.js";

/**
 * The checks of a benchmark task that code decides, on the real change it was made from: the exam
 * fails before the change and passes after it, the names the exam needs are given, and faults made
 * in the change on purpose are noticed. Each run of the exam is in a fresh copy, made and graded as
 * a trial's is.
 */

/** How often the exam is run on each side: a result that changes shows by the third. */
const ROUNDS = 3;

/** A task as its file and its exam are now. */
export interface TaskToCheck {
  suite: string;
  task: BenchTask;
  exam: readonly ExamFile[];
  version: string;
}

export interface CheckContext
  extends Omit<SetupAsk, "taskId" | "refs" | "excused"> {
  checkouts: Readonly<Record<string, string>>;
  actor?: Actor | undefined;
}

type Checked = PayloadMap["bench.task.checked"];
type Verdict = Pick<Checked, "problems" | "faults">;

/** What a check has while it runs: its id in the log, and a folder for its copies. */
interface Running {
  ctx: CheckContext;
  about: TaskToCheck;
  change: RealChange;
  id: string;
  folder: string;
  /** Steps of the setup a trial passes over: they need a repository the task does not start from. */
  excused: readonly string[];
}

const LEFT = /^(\d+)-/;

/** A folder for the copies of one check; what checks that were killed left is removed. */
export function checkFolder({ store }: Pick<CheckContext, "store">): string {
  const all = join(store.paths.dir, "checks");
  mkdirSync(all, { recursive: true });
  for (const name of readdirSync(all)) {
    const pid = LEFT.exec(name)?.[1];
    if (pid !== undefined && !pidAlive(Number(pid)))
      rmSync(join(all, name), { recursive: true, force: true, maxRetries: 3 });
  }
  return mkdtempSync(join(all, `${process.pid}-`));
}

/** What every event of a task's checks names. */
export const versionOf = ({ suite, task, version }: TaskToCheck) => ({
  suite,
  task: task.slug,
  version,
});

/** Writes one event of a check under the check's id. */
export function note<T extends EventType>(
  { store, actor }: Pick<CheckContext, "store" | "actor">,
  id: string,
  type: T,
  payload: PayloadMap[T],
): void {
  const by = actor === undefined ? payload : { ...payload, actor };
  store.append(id, [newEvent(type, by)], { runId: id });
}

/** The files whose faults are tried: what the change did outside its tests, less its documents. */
async function faultsIn(
  { factory }: Pick<CheckContext, "factory">,
  { exam }: Pick<TaskToCheck, "exam">,
  change: RealChange,
): Promise<{ part: RealPart; files: ChangedFile[]; leftOut: number }[]> {
  const hidden = new Set(exam.map(({ path }) => path));
  const isTest = testsOf(factory);
  const faults = [];
  for (const part of change.parts)
    faults.push({
      part,
      ...(await faultsOf(
        part.checkout,
        { base: part.start, head: part.end },
        (path) =>
          isTest(path) ||
          PROSE.test(path) ||
          hidden.has(change.seen(part, path)),
      )),
    });
  return faults;
}

/** Documents, which no test runs. */
const PROSE = /\.(?:md|mdx|rst|adoc|txt)$/i;

function testsOf(factory: CheckContext["factory"]) {
  const { testFiles } = riskConfig(factory);
  return (path: string) => matchesAny(path, testFiles) !== undefined;
}

/** The names the task's exam needs and its real change alone has, as lines for its file. */
export async function namesFor(
  { factory, checkouts }: Pick<CheckContext, "factory" | "checkouts">,
  task: Pick<BenchTask, "refs" | "origin">,
  exam: readonly ExamFile[],
): Promise<string[]> {
  const change = await realChange(task, checkouts);
  return (await findNames(change, exam, testsOf(factory))).map(nameLine);
}

/** Runs one check of the task and records what it found; `MeasureError` when it cannot be run at all. */
export async function runTaskCheck(
  ctx: CheckContext,
  about: TaskToCheck,
  check: TaskCheck,
): Promise<Checked> {
  const change = await realChange(about.task, ctx.checkouts);
  const id = shortId("c");
  const folder = checkFolder(ctx);
  note(ctx, id, "bench.task.check.started", { ...versionOf(about), check });
  try {
    const run = { ctx, about, change, id, folder };
    const excused = check === "names" ? [] : await passedOver(run);
    const verdict = await CHECKS[check]({ ...run, excused });
    const checked: Checked = {
      ...versionOf(about),
      check,
      passed: verdict.problems.length === 0,
      ...verdict,
    };
    note(ctx, id, "bench.task.checked", checked);
    return checked;
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** The steps that fail in an agent's copy of the task and are passed over there, as in a trial. */
async function passedOver({
  ctx,
  about,
  id,
  folder,
}: Omit<Running, "excused">): Promise<string[]> {
  const ask = { ...ctx, taskId: id, refs: about.task.refs };
  if (!isPartial(ask)) return [];
  const dir = join(folder, "agent");
  try {
    const copy = await TrialWorkspace.create(dir, ask.refs, ctx.checkouts);
    const { setup } = await runTrialSetup(ask, "agent", copy.dir);
    return (setup.passedOver ?? []).map(({ step }) => step);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

const CHECKS = {
  names: checkNames,
  exam: checkExam,
  faults: checkFaults,
} satisfies Record<TaskCheck, (run: Running) => Promise<Verdict>>;

async function checkNames({ ctx, about, change }: Running): Promise<Verdict> {
  const { task, exam } = about;
  const names = await findNames(change, exam, testsOf(ctx.factory));
  const missing = namesNotTold(names, trialRequest(task));
  return {
    problems: missing.map(
      (name) =>
        `the exam needs a name that only the real change has, and the agent is not told it: ${nameLine(name)}`,
    ),
  };
}

type Checks = BenchTask["checks"];

const isOther = ({ otherTests }: BenchTask, { name }: { name: string }) =>
  otherTests.includes(name);

/** Grades patches in a fresh copy, which is removed. */
async function grade(
  { ctx, about, id, folder, excused }: Running,
  given: {
    checks: Checks;
    exam: readonly ExamFile[];
    patches: Awaited<ReturnType<typeof writeRealChange>>;
  },
): Promise<Grade> {
  const dir = join(folder, "copy");
  const { task } = about;
  const ask = { ...ctx, taskId: id, refs: task.refs, dir, excused };
  try {
    return await gradeChange({
      ...ask,
      task: { slug: task.slug, checks: given.checks },
      exam: given.exam,
      patches: given.patches,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** How often each check passed over several rounds, or why the setup let none run. */
class Tally {
  readonly passed = new Map<string, number>();
  rounds = 0;
  setupFailed: string | undefined;

  add({ failed, checks }: Grade): void {
    this.rounds += 1;
    this.setupFailed ??= failed;
    for (const { name, passed } of checks)
      this.passed.set(name, (this.passed.get(name) ?? 0) + (passed ? 1 : 0));
  }

  of(name: string): number {
    return this.passed.get(name) ?? 0;
  }
}

async function checkExam(run: Running): Promise<Verdict> {
  const { about, change, folder } = run;
  const { task, exam } = about;
  const own = task.checks.filter((check) => !isOther(task, check));
  const others = task.checks.filter((check) => isOther(task, check));
  if (own.length === 0)
    return { problems: ["the task has no exam: none of its checks is one"] };

  // Without the exam's files: they are the change's, and the other tests may take them in.
  const untouched = new Tally();
  if (others.length > 0)
    untouched.add(await grade(run, { checks: others, exam: [], patches: [] }));
  const before = new Tally();
  for (let i = 0; i < ROUNDS; i += 1)
    before.add(await grade(run, { checks: own, exam, patches: [] }));
  const setup = untouched.setupFailed ?? before.setupFailed;
  if (setup !== undefined)
    return {
      problems: [
        `the factory's setup does not succeed on the starting commit: ${setup}`,
      ],
    };

  const patches = await writeRealChange(change, join(folder, "real"));
  const after = new Tally();
  for (let i = 0; i < ROUNDS; i += 1)
    after.add(await grade(run, { checks: task.checks, exam, patches }));
  if (after.setupFailed !== undefined)
    return {
      problems: [
        `the factory's setup does not succeed on the real change: ${after.setupFailed}`,
      ],
    };
  return {
    problems: [
      ...own.flatMap((check) => examProblems(check, exam, { before, after })),
      ...others.flatMap((check) => otherProblems(check, { untouched, after })),
    ],
  };
}

/** `check exam (node --test a.test.mjs)`, as the task's file has it. */
const named = ({ name, run }: Checks[number]): string => `${name} (${run})`;

function examProblems(
  check: Checks[number],
  exam: readonly ExamFile[],
  { before, after }: { before: Tally; after: Tally },
): string[] {
  const problems: string[] = [];
  const old = before.of(check.name);
  const real = after.of(check.name);
  const files = exam.map(({ path }) => path);
  const tests = files.length === 0 ? "" : `, with ${files.join(", ")}`;
  if (old === before.rounds)
    problems.push(
      `${named(check)}${tests} proves nothing: it passes on the starting commit already`,
    );
  else if (old > 0)
    problems.push(
      `the result of ${named(check)} changes: it passed ${old} of ${before.rounds} times on the starting commit`,
    );
  if (real === 0)
    problems.push(
      `${named(check)} fails on the real change, ${after.rounds} of ${after.rounds} times`,
    );
  else if (real < after.rounds)
    problems.push(
      `the result of ${named(check)} changes: it passed ${real} of ${after.rounds} times on the real change`,
    );
  return problems;
}

function otherProblems(
  check: Checks[number],
  { untouched, after }: { untouched: Tally; after: Tally },
): string[] {
  const problems: string[] = [];
  if (untouched.of(check.name) < untouched.rounds)
    problems.push(
      `the repository's other tests fail on the starting commit: ${named(check)}`,
    );
  const real = after.of(check.name);
  if (real < after.rounds)
    problems.push(
      `the repository's other tests fail on the real change: ${named(check)} passed ${real} of ${after.rounds} times`,
    );
  return problems;
}

/** The exam must notice at least half of the faults. */
async function checkFaults(run: Running): Promise<Verdict> {
  const { ctx, about, change, folder } = run;
  const { task, exam } = about;
  const checks = task.checks.filter((check) => !isOther(task, check));
  const faults = {
    noticed: Array<string>(),
    through: Array<string>(),
    notRun: Array<string>(),
    leftOut: 0,
  };
  for (const { part, files, leftOut } of await faultsIn(ctx, about, change)) {
    faults.leftOut += leftOut;
    for (const { path } of files) {
      const broken = join(folder, "fault");
      const patches = await writeRealChange(change, broken, { part, path });
      const { failed, checks: ran } = await grade(run, {
        checks,
        exam,
        patches,
      });
      const result =
        failed !== undefined
          ? faults.notRun
          : ran.every(({ passed }) => passed)
            ? faults.through
            : faults.noticed;
      result.push(change.seen(part, path));
    }
  }
  return { faults, problems: faultProblems(faults) };
}

function faultProblems({
  noticed,
  through,
}: NonNullable<Checked["faults"]>): string[] {
  const tried = noticed.length + through.length;
  if (tried === 0)
    return [
      "no fault could be tried: the real change has no file but tests and documents that can be taken back alone",
    ];
  return noticed.length * 2 >= tried
    ? []
    : [
        `the exam noticed ${noticed.length} of ${tried} faults, and at least half is needed. It still passes when the real change lacks what it did to: ${through.join(", ")}`,
      ];
}

/** How many times the exam is run at most; the one run of the other tests alone is not counted. */
export async function examRuns(
  ctx: Pick<CheckContext, "factory" | "checkouts">,
  about: TaskToCheck,
  checks: readonly string[],
): Promise<number> {
  let runs = checks.includes("exam") ? 2 * ROUNDS : 0;
  if (!checks.includes("faults")) return runs;
  const change = await realChange(about.task, ctx.checkouts);
  for (const { files } of await faultsIn(ctx, about, change))
    runs += files.length;
  return runs;
}
