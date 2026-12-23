/** Words about the work pool that several readers share. */
import type { WorkHolder } from "../exec/work.js";

/** `check checkpoint 10` for a holder, as a waiter's line names it. */
export function holderText(holder: WorkHolder): string {
  const whose = holder.taskId === undefined ? "" : ` of ${holder.taskId}`;
  return holder.units > 0
    ? `${holder.label}${whose}, ${holder.units}`
    : holder.label;
}
