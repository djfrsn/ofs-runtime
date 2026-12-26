/**
 * `ofs qa`: what was found in a task's change after it was merged. A person or an agent records
 * it, or a delegate this machine declares, as `ofs note` is recorded
 * (`intervene.ts`), and a factory's own QA agent calls the same function. The task that was
 * checked does not change: the fix that `--fix` starts is a task of its own (`cause.ts`).
 */
import type { IntervenedBy } from "../exec/events.js";
import type { QaFinding } from "../exec/events/qa.js";
import { InterventionError } from "../exec/interventions.js";
import { everLanded } from "../exec/landed.js";
import { qaChecks, type QaCheck } from "../exec/qa.js";
import { type QaAsk, qaAsk, QaError } from "../exec/qa-ask.js";
import { assertCheckable, writeQa } from "../exec/qa-write.js";
import type { RegisteredFactory } from "../registry/config.js";
import { startTask } from "./api.js";
import { assertCause } from "./cause.js";
import { type InterventionActor, madeBy } from "./intervene.js";
import { checkedTask } from "./landed-task.js";
import { type Located, taskSummary, type TaskSummary } from "./records.js";
import { commitOf } from "./resolve.js";
import type { Runtime } from "./runtime.js";
import { targetOfLanded } from "./task-target.js";

/** What was recorded. */
export interface RecordedQa {
  task: TaskSummary;
  check: QaCheck;
  /** Whether the log records a landing, which the start of a fix asks for. */
  landed: boolean;
  /** The task that was queued for what was found, when one was asked for. */
  fix?: TaskSummary;
}

/** A task, and its checks as they stand. */
interface TaskChecks extends Pick<RecordedQa, "task" | "landed"> {
  checks: QaCheck[];
}

/** The checks of the task `named` names (`checkedTask`). */
export function readQa(
  runtime: Runtime,
  named: string,
  within?: RegisteredFactory,
): TaskChecks {
  const { entry, store, task } = checkedTask(runtime, named, within);
  return {
    task: taskSummary(entry, task, store),
    checks: qaChecks(store, task.id),
    landed: everLanded(store, task) !== undefined,
  };
}

const FULL_COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * The full id of a commit somebody named: one the task landed, one of its repositories', or a full
 * id as it was given, since a merge made on the forge may not have been fetched here.
 */
async function fullCommit(
  runtime: Runtime,
  { store, task }: ReturnType<typeof checkedTask>,
  named: string,
): Promise<string> {
  const commit = named.toLowerCase();
  const landed = everLanded(store, task)?.commits.find((one) =>
    one.startsWith(commit),
  );
  if (landed !== undefined) return landed;
  try {
    const found = await commitOf(
      runtime,
      store,
      task.id,
      commit,
      "Give the commit's full id",
    );
    return found.commit;
  } catch (error) {
    if (!(error instanceof InterventionError)) throw error;
    if (FULL_COMMIT.test(commit)) return commit;
    throw new QaError(error.message);
  }
}

/** The check with every commit by its full id, and the landed commit where none was named. */
async function withCommits(
  runtime: Runtime,
  found: ReturnType<typeof checkedTask>,
  ask: QaAsk,
): Promise<QaAsk> {
  const findings: QaFinding[] = [];
  for (const finding of ask.findings)
    findings.push(
      finding.before === undefined
        ? finding
        : {
            ...finding,
            before: await fullCommit(runtime, found, finding.before),
          },
    );
  const commit =
    ask.commit === undefined
      ? everLanded(found.store, found.task)?.commits[0]
      : await fullCommit(runtime, found, ask.commit);
  const out: QaAsk = { ...ask, findings };
  if (commit !== undefined) out.commit = commit;
  return out;
}

/** The request of the task that mends what a check found: the findings, and where they are from. */
function fixRequest(taskId: string, { commit, findings, note }: QaAsk): string {
  const at = commit === undefined ? "" : ` (commit ${commit.slice(0, 12)})`;
  const each = findings.map((finding, i) => {
    const { what, shown, file, line, severity, category, before } = finding;
    const where = line === undefined ? file : `${file}:${line}`;
    const facts = [
      ["Shown by", shown],
      ["At", where],
      ["Severity", severity],
      ["Category", category],
      ["Still right at commit", before],
    ].flatMap(([name, value]) =>
      value === undefined ? [] : [`   ${name}: ${value}`],
    );
    return [`${i + 1}. ${what}`, ...facts].join("\n");
  });
  return [
    `Mend what was found in the merged change of task ${taskId}${at}:`,
    ...each,
    ...(note === undefined ? [] : [note]),
  ].join("\n\n");
}

/** Queues the task for what was found, which writes the check with it, and returns the task. */
async function startFix(
  runtime: Runtime,
  found: Located & { task: { id: string } },
  ask: QaAsk,
  who: IntervenedBy,
): Promise<TaskSummary> {
  const { entry, task } = found;
  const request = fixRequest(task.id, ask);
  const title = ask.findings[0]?.what ?? request;
  const started = await startTask(runtime, {
    request,
    // Its name comes from the problem, not from the sentence every such request begins with.
    item: { request: title },
    chosen: { entry },
    targetBranch: await targetOfLanded(runtime, found),
    detach: true,
    ...(who.actor !== undefined && { actor: who.actor }),
    causedBy: { task: task.id, check: { ask, who } },
  });
  return started.task;
}

/**
 * Records one check of the task `named` names (`checkedTask`). `given` holds the event's own fields
 * as somebody wrote them. With `fix` one task is queued for what was found, and the check and the
 * task are written together or not at all.
 */
export async function recordQa(
  runtime: Runtime,
  named: string,
  given: unknown,
  actor: InterventionActor & { fix?: boolean; within?: RegisteredFactory },
): Promise<RecordedQa> {
  const { fix = false, within } = actor;
  const who = madeBy(runtime, actor, "record a check");
  const found = checkedTask(runtime, named, within);
  const { entry, store, task } = found;
  const asked = qaAsk(given, { fix, checks: qaChecks(store, task.id) });
  if (fix) assertCause(store, task);
  else assertCheckable(store, task);
  const ask = await withCommits(runtime, found, asked);
  const landed = everLanded(store, task) !== undefined;
  const summary = () =>
    taskSummary(entry, store.getTask(task.id) ?? task, store);
  if (!fix) {
    const check = writeQa(store, task.id, ask, { who });
    return { task: summary(), check, landed };
  }
  const started = await startFix(runtime, found, ask, who);
  const check = qaChecks(store, task.id).find((one) => one.fix === started.id);
  if (check === undefined) throw new Error("the check was not logged");
  return { task: summary(), check, landed, fix: started };
}
