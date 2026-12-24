/**
 * How many of an application's guarantees the last run of their checks found kept and broken, for
 * each task: folded with the rest of a factory's index (`index-cache.ts`), so a list of thousands
 * of tasks reads no log. What was found of each is in the detail of a task only.
 */
import { z } from "zod";
import type { NumbersEvent } from "../../../numbers/index.js";
import type { TaskRowView } from "../api-types.js";

/** What the row of a task has of it. */
export type GuaranteeRow = Pick<TaskRowView, "guarantees">;

export const FINDINGS_EVENT_TYPES: readonly string[] = ["findings.recorded"];

const Run = z.object({
  findings: z.array(z.object({ status: z.string() })),
});

/** Takes the place of what an earlier run found; an event of another type changes nothing. */
export function foldFindings(
  all: Map<string, GuaranteeRow>,
  taskId: string,
  event: Pick<NumbersEvent, "type" | "payload">,
): void {
  if (!FINDINGS_EVENT_TYPES.includes(event.type)) return;
  const run = Run.safeParse(event.payload);
  const findings = run.success ? run.data.findings : [];
  const of = (status: string) =>
    findings.filter((one) => one.status === status).length;
  const guarantees = {
    kept: of("kept"),
    broken: of("broken"),
    error: of("error"),
  };
  all.set(taskId, { guarantees });
}
