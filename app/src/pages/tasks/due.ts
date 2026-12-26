/**
 * The answer, read again when a time it promises has passed: with no runner no event brings a new
 * answer, and a row would go on saying that its task is tried again at a time that is over.
 */
import { useEffect, useState } from "react";
import { useCameAt } from "../../shell/clock.ts";
import type { TaskData, TasksData } from "./reads.ts";

/** The longest a browser's timer waits; one that is due later is left to a later answer. */
const LONGEST_MS = 2 ** 31 - 1;

const dueOf = ({ doing, retryDueAt }: TaskData) =>
  retryDueAt ?? (doing?.kind === "limit" ? doing.resetsAt : undefined);

/** The first time after `now` that a row promises. */
function nextDue({ tasks }: TasksData, now: string): string | undefined {
  let next: string | undefined;
  for (const task of tasks) {
    const due = dueOf(task);
    if (due === undefined || !(Date.parse(due) > Date.parse(now))) continue;
    if (next === undefined || Date.parse(due) < Date.parse(next)) next = due;
  }
  return next;
}

/** The answer with its time moved on to the last such time that has passed. */
export function useDue(data: TasksData): TasksData {
  const cameAt = useCameAt(data.now);
  const [read, setRead] = useState({ of: data, data });
  const shown = read.of === data ? read.data : data;
  const next = nextDue(data, shown.now);
  useEffect(() => {
    if (next === undefined) return undefined;
    const ahead = Date.parse(next) - Date.parse(data.now);
    const wait = Math.max(0, cameAt + ahead - Date.now());
    if (wait > LONGEST_MS) return undefined;
    const timer = setTimeout(
      () => setRead({ of: data, data: { ...data, now: next } }),
      wait,
    );
    return () => clearTimeout(timer);
  }, [data, cameAt, next]);
  return shown;
}
