// What an event leaves behind. Nothing is asked of GitHub here: a delivery has ten seconds, and a
// job reads what became of the pull requests (look.js). An event brings at most eight records.
import {
  MEASURES,
  measured,
  pullsOf,
  recordOf,
  valuesOf,
} from "./measures.js";
import { isPull, opened } from "./observations.js";

/** Every record of the plugin that the query names, a page after the other. */
export async function readAll(records, query) {
  const all = [];
  let cursor;
  do {
    const page = await records.read({ ...query, cursor });
    all.push(...page.records);
    cursor = page.next;
  } while (cursor !== undefined);
  return all;
}

/** What a record of a task is replaced by: one of the same id, or of the same measure. */
export const nameOf = (one) => one.id ?? one.measure;

/** The records of a task with some of them replaced by newer ones. */
export function replaced(records, by) {
  const all = new Map(records.map((one) => [nameOf(one), one]));
  for (const one of by) all.set(nameOf(one), one);
  return [...all.values()];
}

/** The time from the request to the first pull request of the task. */
function untilOpened(request, task, at) {
  const says =
    request === undefined
      ? "the time of the request is not known"
      : Math.max(0, at - Date.parse(request.time));
  return measured(MEASURES.toOpen, task, at, says);
}

/** The handlers of the two events. */
export function handlersOf(records) {
  // What this process has answered: the host may not have stored it yet when the next event comes.
  const answered = new Map();
  const seen = new Set();

  const answer = (task, fresh) => {
    answered.set(task, replaced(answered.get(task) ?? [], fresh));
    return fresh;
  };

  /**
   * The time of the request is kept as that of a value which is not known yet. An observation would
   * be one more row on the timeline of every task.
   */
  const created = ({ task, time }) =>
    answer(task.id, [
      measured(
        MEASURES.toOpen,
        task.id,
        Date.parse(time),
        "the task has opened no pull request yet",
      ),
    ]);

  /** Keeps the first delivery of each pull request, and passes over the later ones. */
  const delivered = async (event) => {
    const pull = opened(event);
    const { task } = pull;
    if (seen.has(pull.id)) return [];
    seen.add(pull.id);
    // Asked by its id and not by the task: one that two tasks delivered was opened once.
    const known = await records.read({ id: pull.id, limit: 1 });
    if (known.records.length > 0) return [];

    const stored = await readAll(records, { task });
    const before = replaced(stored, answered.get(task) ?? []);
    const all = [...before, pull];
    const pulls = pullsOf(all);
    const at = pulls[0].openedAt;
    const fresh = [pull, measured(MEASURES.opened, task, at, pulls.length)];
    if (!before.some(isPull))
      fresh.push(
        untilOpened(recordOf(before, MEASURES.toOpen), task, at),
        ...valuesOf(all, task, { open: "GitHub has not been asked yet" }),
      );
    return answer(task, fresh);
  };

  return { created, delivered };
}
