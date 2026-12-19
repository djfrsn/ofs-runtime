/**
 * Formatting numbers, money, times and statuses for display. Missing is never shown as zero.
 * The words are those of the current page (`src/ui/web/format.ts`), which this package cannot
 * import: it compiles on its own.
 */
import type { CostView, TaskStatus } from "../../src/ui/web/api-types.ts";

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function money(usd: number): string {
  if (usd === 0) return "$0.00";
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  if (Math.abs(usd) < 100) return `$${usd.toFixed(2)}`;
  return `$${Math.round(usd).toLocaleString("en-US")}`;
}

/** What a gap in a cost is, in the words the Numbers view uses: "2 turns reported no cost". */
export function turnsWithNoCost(n: number): string {
  return `${plural(n, "turn")} reported no cost`;
}

export interface CostText {
  /** "$1.20", "not reported", or "—" when there was no agent turn at all. */
  readonly main: string;
  /** What is missing, in words, when something is. */
  readonly note: string | null;
  /** True when no turn reported a cost: the main text then says so and is never a number. */
  readonly missing: boolean;
}

/** A cost with its gaps. A cost no turn reported is "not reported", never "$0.00". */
export function costText(cost: CostView): CostText {
  const turns = cost.reported + cost.notReported;
  if (turns === 0) return { main: "—", note: "no agent turns", missing: true };
  if (cost.usd === null) {
    return {
      main: "not reported",
      note: turnsWithNoCost(cost.notReported),
      missing: true,
    };
  }
  if (cost.notReported > 0) {
    return {
      main: money(cost.usd),
      note: turnsWithNoCost(cost.notReported),
      missing: false,
    };
  }
  return { main: money(cost.usd), note: null, missing: false };
}

/** A duration: "45s", "12m", "3h 05m", "2d 4h". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const hours = Math.floor(m / 60);
  if (hours < 24) return `${hours}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** Time since `iso`, measured on the server's clock `now` (so a test clock works). */
export function age(iso: string, now: string): string {
  return duration(Date.parse(now) - Date.parse(iso));
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local time of day, to the second: "09:15:04". */
export function clock(at: Date): string {
  const p = pad2;
  return `${p(at.getHours())}:${p(at.getMinutes())}:${p(at.getSeconds())}`;
}

export const TASK_STATUSES: readonly TaskStatus[] = [
  "queued",
  "running",
  "waiting_gate",
  "completed",
  "failed",
  "cancelled",
];

const STATUS_LABEL = {
  queued: "queued",
  running: "running",
  waiting_gate: "at a gate",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
} satisfies { readonly [S in TaskStatus]: string };

const STATUS_MEANING = {
  queued: "waits for a runtime process to pick it up",
  running:
    "started; its agents and checks work while a runtime process runs it",
  waiting_gate: "waits for a person to answer a gate",
  completed: "reached the end of its blueprint",
  failed: "stopped on an error or a limit; ofs retry continues it",
  cancelled: "stopped by a person; it does not continue",
} satisfies { readonly [S in TaskStatus]: string };

export function statusLabel(status: TaskStatus): string {
  return STATUS_LABEL[status];
}

export function statusMeaning(status: TaskStatus): string {
  return STATUS_MEANING[status];
}
