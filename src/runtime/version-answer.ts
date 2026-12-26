/**
 * What a person says of a released version (`ofs done` and the page of the Inbox, docs/execution.md,
 * "Marking a version done"): its tasks are done, but for those with a note, which are opened again.
 * `human.ts` and `delegate-commands.ts` settle who says it; nothing here checks that.
 *
 * All of it is written in one transaction, in which each task is looked at once more. So a command
 * that is stopped wrote all or nothing, the same answer given again changes nothing, and one that
 * disagrees with what was said meanwhile is refused whole.
 */
import type { CommitMark } from "../exec/commit-marks.js";
import { noteActor } from "../exec/actor.js";
import { InterventionError, type Who } from "../exec/interventions.js";
import { lastReopened } from "../exec/rounds.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { marksOf, writeMark } from "./mark-write.js";
import { taskNamed } from "./records.js";
import { prepareReopen, type ReopenedTask } from "./reopen.js";
import type { Runtime } from "./runtime.js";
import {
  type AnswerableVersion,
  personMarksOf,
  releasedVersions,
  versionNamed,
} from "./versions.js";

export interface VersionAnswer {
  /** Its name, or its commit. */
  version: string;
  /** The tasks that are done, by id or ticket key; left out, every one that waits and has no note. */
  done?: readonly string[] | undefined;
  /** The tasks something is wrong with, and what. */
  wrong: readonly { task: string; note: string }[];
}

export interface AnsweredVersion {
  version: string;
  commit: string;
  /** The tasks this answer gave the mark, and those it opened again. */
  done: string[];
  reopened: ReopenedTask[];
  /** All of it was said before: nothing was written. */
  unchanged: boolean;
}

/** Who is recorded with the marks and with the reopened tasks: a delegate has a rule for each. */
interface Giver {
  mark: Who;
  reopen: Who;
}

const refused = (message: string) => new InterventionError(message);

/** Who, as `mark.given` carries it. */
function giverOf(
  who: Who,
): Omit<CommitMark, "tasks" | "repo" | "mark" | "result" | "commit"> {
  const out: ReturnType<typeof giverOf> = {
    by: who.by,
    channel: who.channel ?? "api",
    ...(who.interactive !== undefined && { interactive: who.interactive }),
    ...who.delegated,
  };
  noteActor(out, who.actor);
  return out;
}

/** The answer with each task by its id. */
interface ReadAnswer {
  done: string[] | undefined;
  /** What is wrong, by the task. */
  notes: Map<string, string>;
}

/** The answer with each task by its id; throws for one named twice and for a note that says nothing. */
function readAnswer(
  store: Store,
  { done, wrong }: VersionAnswer,
  where: string,
): ReadAnswer {
  const idOf = (named: string) => taskNamed(store, named, where).id;
  const notes = new Map<string, string>();
  for (const { task, note } of wrong) {
    const id = idOf(task);
    if (note.trim() === "")
      throw refused(
        `say what is wrong with task ${id}: its worker is given it`,
      );
    if (notes.has(id)) throw refused(`task ${id} is named twice`);
    notes.set(id, note.trim());
  }
  const ids = done?.map(idOf);
  const both = ids?.find((id) => notes.has(id));
  if (both !== undefined)
    throw refused(`task ${both} is called done and wrong: say one of them`);
  return { done: ids && [...new Set(ids)], notes };
}

async function versionOf(
  store: Store,
  checkouts: Record<string, string>,
  named: string,
  where: string,
): Promise<AnswerableVersion> {
  const found = await versionNamed(store, checkouts, named);
  if (found !== undefined) return found;
  const all = releasedVersions(store);
  throw refused(
    all.includes(named)
      ? `the commit of version ${named} is in none of the checkouts of ${where}: fetch it there and try again`
      : `${where} released no version ${JSON.stringify(named)}; ${all.length === 0 ? "its log names none" : `the last ones: ${all.slice(0, 5).join(", ")}`}`,
  );
}

/** Whether what is asked for a task was said already: it is opened again with this very note, or has the marks. */
function saidBefore(
  store: Store,
  id: string,
  note: string | undefined,
  marks: readonly string[],
): boolean {
  if (note !== undefined)
    return lastReopened(store, id)?.payload.reason === note;
  const has = marksOf(store, id);
  return (
    marks.length > 0 && marks.every((mark) => has.get(mark)?.result === "green")
  );
}

export async function answerLocatedVersion(
  runtime: Runtime,
  entry: RegisteredFactory,
  answer: VersionAnswer,
  who: Giver,
): Promise<AnsweredVersion> {
  const store = runtime.store(entry);
  const where = `${entry.name} (${entry.id})`;
  const { done, notes } = readAnswer(store, answer, where);
  const { checkouts } = runtime.config();
  const version = await versionOf(store, checkouts, answer.version, where);
  const waits = version.tasks.map(({ id }) => id);
  const asDone = done ?? waits.filter((id) => !notes.has(id));

  const reopen = new Map<string, () => ReopenedTask>();
  for (const [id, reason] of notes) {
    // Asked right before: the same answer from another window may have been written by now.
    if (version.lackingNow(id).length === 0) continue;
    const found = { entry, store, task: taskNamed(store, id, where) };
    reopen.set(id, await prepareReopen(runtime, found, { reason }, who.reopen));
  }

  return store.transaction(() => {
    const given = new Map<string, string[]>();
    const reopened: ReopenedTask[] = [];
    for (const id of [...asDone, ...notes.keys()]) {
      const note = notes.get(id);
      const lacking = version.lackingNow(id);
      if (lacking.length === 0) {
        if (saidBefore(store, id, note, personMarksOf(store, id))) continue;
        throw refused(
          `task ${id} does not wait in version ${version.version} any more: something else was said of it, or it is not in that version. Nothing was recorded; look at what waits now with ofs done`,
        );
      }
      if (note === undefined) {
        for (const mark of lacking)
          given.set(mark, [...(given.get(mark) ?? []), id]);
        continue;
      }
      const write = reopen.get(id);
      if (write === undefined)
        throw refused(
          `task ${id} changed while this was recorded. Nothing was recorded; try again`,
        );
      reopened.push(write());
    }
    const marked = new Set<string>();
    for (const [mark, among] of given) {
      const said: Omit<CommitMark, "tasks"> = {
        mark,
        result: "green",
        commit: version.commit,
        repo: version.repository,
        ...giverOf(who.mark),
      };
      const { tasks } = writeMark(store, said, among, version.isHeld);
      for (const id of tasks) marked.add(id);
    }
    return {
      version: version.version,
      commit: version.commit,
      done: [...marked],
      reopened,
      unchanged: marked.size === 0 && reopened.length === 0,
    };
  });
}
