import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { buildCommandEnv } from "../exec/command-env.js";
import { runCommand } from "../exec/commands.js";
import { newEvent } from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import type { CheckResult } from "./report.js";
import { MeasureError } from "./scorers.js";
import type { BenchTask } from "./suite.js";
import { applyChange, type TrialPatch } from "./trial-change.js";
import {
  runTrialSetup,
  type SetupAsk,
  type TrialSetup,
} from "./trial-setup.js";
import { TrialWorkspace } from "./trial-workspace.js";

/**
 * The exam of a benchmark trial: the agent's change alone, in a fresh copy of the starting commit,
 * with the factory's setup, then the exam's files, then the checks. It reads nothing of the copy
 * the agent worked in, so a kept patch can be graded the same way again.
 */

/** The most output of one check that is kept, in characters: its end. */
const MAX_OUTPUT = 1_000_000;

/** One file of the exam: its path seen from the folder the checks run in, and what is in it. */
export interface ExamFile {
  path: string;
  mode: number;
  data: Buffer;
}

/**
 * The files of a task's exam, read before any agent starts: what is graded is what the suite held
 * then. None for a task that names no folder.
 */
export function readExamFiles(
  suiteDir: string,
  task: Pick<BenchTask, "slug" | "examFiles" | "checks">,
): ExamFile[] {
  if (task.examFiles === undefined) return [];
  const where = `the exam files of task ${task.slug} (${task.examFiles})`;
  if (task.checks.length === 0)
    throw new MeasureError(`${where} serve no check: the task has none`);
  const folder = join(suiteDir, task.examFiles);
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory())
    throw new MeasureError(`${where} are not a folder of the suite`);
  const files: ExamFile[] = [];
  for (const entry of readdirSync(folder, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) continue;
    const file = join(entry.parentPath, entry.name);
    const path = relative(folder, file).split(sep).join("/");
    if (!entry.isFile())
      throw new MeasureError(`${where} hold ${path}, which is no plain file`);
    files.push({ path, mode: statSync(file).mode, data: readFileSync(file) });
  }
  if (files.length === 0)
    throw new MeasureError(`${where} are an empty folder`);
  return files.toSorted((a, b) => (a.path < b.path ? -1 : 1));
}

/**
 * The exam's files that a change touches: the file itself, a folder it lies in that the change made
 * a file or a link, or files below its path.
 */
export function touchedExam(
  exam: readonly ExamFile[],
  changed: readonly string[],
): string[] {
  return exam
    .map((file) => file.path)
    .filter((path) =>
      changed.some(
        (c) =>
          c === path || path.startsWith(`${c}/`) || c.startsWith(`${path}/`),
      ),
    );
}

/** Puts the exam's files into the copy, over whatever the change has in their place. */
function placeExam(cwd: string, exam: readonly ExamFile[]): void {
  for (const { path, mode, data } of exam) {
    let at = cwd;
    const names = path.split("/");
    const last = names.pop() ?? "";
    for (const name of names) {
      at = join(at, name);
      // A link here would lead the exam's file out of the copy.
      if (!lstatSync(at, { throwIfNoEntry: false })?.isDirectory()) {
        rmSync(at, { force: true });
        mkdirSync(at);
      }
    }
    const file = join(at, last);
    rmSync(file, { recursive: true, force: true });
    writeFileSync(file, data);
    chmodSync(file, mode);
  }
}

export interface GradeAsk extends SetupAsk {
  checkouts: Readonly<Record<string, string>>;
  /** Where the fresh copy is made; it must not exist, and the caller removes it. */
  dir: string;
  task: Pick<BenchTask, "slug" | "checks">;
  exam: readonly ExamFile[];
  patches: readonly Pick<TrialPatch, "name" | "file">[];
}

export interface Grade {
  setup: TrialSetup;
  checks: CheckResult[];
  /** Why there are no checks: the factory's setup does not succeed on the change. */
  failed?: string;
  /** Every command of the exam with its output. */
  output: string[];
}

/** Grades a change in a fresh copy. */
export async function gradeChange(ask: GradeAsk): Promise<Grade> {
  const copy = await TrialWorkspace.create(ask.dir, ask.refs, ask.checkouts);
  await applyChange(copy, ask.patches);
  const { setup, failed, output } = await runTrialSetup(ask, "exam", copy.dir);
  if (failed !== undefined) return { setup, checks: [], failed, output };
  placeExam(copy.cwd, ask.exam);
  const checks: CheckResult[] = [];
  for (const check of ask.task.checks) {
    const { result, text } = await runCheck(ask, check, copy.cwd);
    checks.push(result);
    output.push(text);
  }
  return { setup, checks, output };
}

function tail(text: string, lines = 30): string {
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}

async function runCheck(
  ask: GradeAsk,
  check: BenchTask["checks"][number],
  cwd: string,
): Promise<{ result: CheckResult; text: string }> {
  const { store, taskId } = ask;
  const started = Date.now();
  const run = await runCommand(check.run, {
    cwd,
    timeoutMs: check.timeoutSeconds * 1000,
    maxOutput: MAX_OUTPUT,
    // The same cleaned environment as a stage's checks (decision 238).
    env: buildCommandEnv(ask.commands, {
      ...ask.env,
      OFS_TASK_ID: taskId,
      OFS_BENCH_TASK: ask.task.slug,
    }),
  });
  const ran = {
    name: check.name,
    command: check.run,
    passed: run.exitCode === 0,
    exitCode: run.exitCode,
    timedOut: run.timedOut,
    durationMs: Date.now() - started,
  };
  store.append(
    taskId,
    [
      newEvent("bench.check.ran", {
        ...ran,
        output: store.putText(run.output, { blob: true }),
      }),
    ],
    { runId: rootRunId(taskId) },
  );
  const how = run.timedOut ? "timed out" : `exit ${run.exitCode ?? "none"}`;
  return {
    result: { ...ran, outputTail: tail(run.output) },
    text: `## Check ${check.name}: ${how}\n\n$ ${check.run}\n${run.output}`,
  };
}
