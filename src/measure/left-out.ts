import type { LeftOutTask } from "../exec/events/benchmark.js";

/** The tasks a comparison leaves out, one line for each reason. */
export function leftOutLines(leftOut: readonly LeftOutTask[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const { task, reason } of leftOut)
    byReason.set(reason, [...(byReason.get(reason) ?? []), task]);
  return [...byReason].map(
    ([reason, tasks]) => `${tasks.join(", ")}: ${reason}`,
  );
}
