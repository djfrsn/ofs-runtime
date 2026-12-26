/**
 * Writing the record of a check of a task's merged change (`ofs qa`): one `qa.recorded` in the
 * log of the task that was checked, and nothing else of it changes. Reading it back is `qa.ts`.
 */
import { newEvent, type IntervenedBy, type PayloadMap } from "./events.js";
import type { QaChecker, QaReviewed } from "./events/qa.js";
import { rootRunId } from "./ids.js";
import { everLanded } from "./landed.js";
import { qaChecks, type QaCheck } from "./qa.js";
import { type QaAsk, QaError, standing } from "./qa-ask.js";
import { TERMINAL_STATUSES, type Store, type TaskRecord } from "./store.js";

/** Throws unless there is a change to check: the task ended, and completed or landed. */
export function assertCheckable(store: Store, task: TaskRecord): void {
  const { id, status } = task;
  if (!TERMINAL_STATUSES.includes(status))
    throw new QaError(
      `task ${id} has not ended (it is ${status}): a check is of a merged change, so record it when the task has ended`,
    );
  if (status !== "completed" && everLanded(store, task) === undefined)
    throw new QaError(
      `task ${id} is ${status} and its log records no landing, so there is no merged change to check`,
    );
}

/** Who made the check and what was compared: said now, else as the check it replaces has it. */
function made(
  before: QaCheck | undefined,
  checker: QaChecker | undefined,
  compared: QaReviewed[] | undefined,
): Partial<PayloadMap["qa.recorded"]> {
  const out: Partial<PayloadMap["qa.recorded"]> = {};
  const by = checker ?? before?.checker;
  const reviewed = compared ?? before?.reviewed ?? [];
  if (by !== undefined) out.checker = by;
  if (reviewed.length > 0) out.reviewed = reviewed;
  if (compared !== undefined) out.compared = true;
  return out;
}

/**
 * Records the check. Its number is given here, inside the transaction, so two that are recorded at
 * the same moment get two numbers. `fix` is the task that was started for what it found; a
 * correction keeps the one of the check it replaces, and no second one is started for a check.
 * `checker` is the agent that made the check, and `compared` what it then found of the reviewer's
 * blocking findings: a correction keeps both.
 */
export function writeQa(
  store: Store,
  taskId: string,
  ask: QaAsk,
  {
    who,
    fix,
    checker,
    compared,
  }: {
    who: IntervenedBy;
    fix?: string;
    checker?: QaChecker;
    compared?: QaReviewed[];
  },
): QaCheck {
  return store.transaction(() => {
    const checks = qaChecks(store, taskId);
    const { replaces } = ask;
    const before =
      replaces === undefined ? undefined : standing(checks, replaces);
    if (fix !== undefined && before?.fix !== undefined)
      throw new QaError(
        `task ${before.fix} was already started for check ${before.cycle} of task ${taskId}`,
      );
    const payload: PayloadMap["qa.recorded"] = {
      ...ask,
      ...who,
      ...made(before, checker, compared),
      cycle: replaces ?? (checks.at(-1)?.cycle ?? 0) + 1,
    };
    const started = fix ?? before?.fix;
    if (started !== undefined) payload.fix = started;
    const [event] = store.append(taskId, [newEvent("qa.recorded", payload)], {
      runId: rootRunId(taskId),
    });
    if (event === undefined) throw new Error("the check was not logged");
    return { ...payload, at: event.time };
  });
}
