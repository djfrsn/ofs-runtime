/**
 * The work of accepting a change of a factory's files (`ofs accept`, D-own-files-1) once it is
 * settled that the caller may: reading the files as they are now, and the record. Who may is
 * `human.ts` for a person and `delegate-accept.ts` for a delegate; nothing else imports this.
 */
import { acceptFactory, type Accepter } from "../exec/factory-accept.js";
import { shortDigest } from "../exec/factory-digest.js";
import type { RegisteredFactory } from "../registry/config.js";
import { taskSummary, type locateTask, type TaskSummary } from "./records.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";
import { packageVersion } from "./version.js";

/** A factory change accepted for one task. */
export interface AcceptedChange {
  task: TaskSummary;
  /** The digest the task ran under; absent for a task that had none recorded. */
  from?: string;
  /** The digest it runs under from now on: the factory as its files are now. */
  digest: string;
}

/**
 * The digest of the files as they are now, from the task's own source: the working tree, or the
 * task's commit (415). Files that do not validate are refused with the installed version named
 * first: an install older than the files finds settings it does not know, and the findings alone
 * read as a broken factory.
 */
export async function digestToAccept(
  runtime: Runtime,
  entry: RegisteredFactory,
  taskId: string,
): Promise<string> {
  try {
    return await runtime.freshDigest(entry, taskId);
  } catch (error) {
    if (
      !(error instanceof FactoryNotRunnableError) ||
      !error.diagnostics.some((d) => d.severity === "error")
    )
      throw error;
    throw new FactoryNotRunnableError(
      entry,
      error.diagnostics,
      `factory ${entry.name} (${entry.id}) is not valid under the installed ofs ${packageVersion()}; its files may use settings newer than this version`,
    );
  }
}

/** Accepts the files as they are now for the task, as `who`; the task's next run is under them. */
export async function acceptForTask(
  runtime: Runtime,
  { entry, store, task }: ReturnType<typeof locateTask>,
  who: Accepter,
): Promise<AcceptedChange> {
  const digest = await digestToAccept(runtime, entry, task.id);
  const accepted = acceptFactory(store, task.id, digest, who);
  const out: AcceptedChange = {
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
    digest: accepted.digest,
  };
  if (accepted.from !== undefined) out.from = accepted.from;
  return out;
}

/** The change in words: `abc123def456 -> 0f1e2d3c4b5a`. */
export function changeText(change: AcceptedChange): string {
  return `${change.from === undefined ? "none" : shortDigest(change.from)} -> ${shortDigest(change.digest)}`;
}
