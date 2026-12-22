/**
 * Formatting numbers, money, times and statuses for display. Missing is never shown as zero.
 * Views use these and keep no copy of their own.
 */
import type { CostView, TaskStatus } from "../../src/ui/server/api-types.ts";

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What a value the log did not report says, in every view: never a zero. */
export const NOT_REPORTED = "not reported";

/** Money: "$0.00", "$0.0042" below a cent, "$1.50", "$1,234" from a hundred dollars up. */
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

/** What an estimated amount says beside itself, so it is never read as a reported cost. */
export function estimatedNote(usd: number, turns: number): string {
  return `~${money(usd)} estimated from token prices over ${plural(turns, "turn")}`;
}

export interface CostText {
  /** "$1.20", "~$0.01" for an estimate, "not reported", or "—" with no agent turn at all. */
  readonly main: string;
  /** What is estimated and what is missing, in words, when either is. */
  readonly note: string | null;
  /** True when no turn reported a cost: the main text then says so and is never a number. */
  readonly missing: boolean;
  /** True when `main` is an estimate rather than a cost an adapter reported. */
  readonly estimated: boolean;
}

/** The notes of a cost: what was estimated, and how many turns reported neither. */
function notes(cost: CostView): string | null {
  const parts: string[] = [];
  if (cost.estimatedUsd !== null)
    parts.push(estimatedNote(cost.estimatedUsd, cost.estimated));
  if (cost.notReported > 0) parts.push(turnsWithNoCost(cost.notReported));
  return parts.length === 0 ? null : parts.join(" · ");
}

/**
 * A cost with its gaps. A cost no turn reported is "not reported", never "$0.00"; an estimate is
 * marked as one and is never added into a reported sum.
 */
export function costText(cost: CostView): CostText {
  const turns = cost.reported + cost.estimated + cost.notReported;
  if (turns === 0)
    return {
      main: "—",
      note: "no agent turns",
      missing: true,
      estimated: false,
    };
  const note = notes(cost);
  if (cost.usd !== null)
    return { main: money(cost.usd), note, missing: false, estimated: false };
  if (cost.estimatedUsd !== null)
    return {
      main: `~${money(cost.estimatedUsd)}`,
      note,
      missing: false,
      estimated: true,
    };
  return {
    main: NOT_REPORTED,
    note: turnsWithNoCost(cost.notReported),
    missing: true,
    estimated: false,
  };
}

/** A duration: "45s", "12m", "3h 05m", "2d 4h". A negative one is "0s". */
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

/** A duration in milliseconds, or "not reported" when none was. */
export function msText(ms: number | null): string {
  return ms === null ? NOT_REPORTED : duration(ms);
}

/** A benchmark's cost to four decimals, as `ofs bench` prints it ("$0.0420"): these sums are small. */
export function benchUsd(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

/** A benchmark's cost to four decimals, or "not reported". */
export function benchCost(usd: number | null): string {
  return usd === null ? NOT_REPORTED : benchUsd(usd);
}

/** A share as a whole percentage ("67%"), or "not reported". */
export function pctText(share: number | null): string {
  return share === null ? NOT_REPORTED : `${Math.round(share * 100)}%`;
}

/** A token count: "820", "8.2k", "34k", "1.2M"; `null` is "not reported". */
export function tokens(n: number | null): string {
  if (n === null) return NOT_REPORTED;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** A size in bytes: "512 B", "3.4 KB". */
export function byteSize(size: number): string {
  return size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`;
}

/** Time since `iso` on the server's clock `now`, or "—" when the log does not say when. */
export function ageOrDash(iso: string | undefined, now: string): string {
  return iso === undefined ? "—" : age(iso, now);
}

/**
 * Local date and time, to the second: "2026-03-02 09:15:04". "—" when there is no time; a text
 * that is no time is shown as given.
 */
export function stamp(iso: string | undefined): string {
  if (iso === undefined) return "—";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const date = `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`;
  return `${date} ${clock(at)}`;
}

/**
 * The time of day of `stamp`: "09:15:04". It is the end of the stamp, so no time gives "" and a
 * text that is no time gives what follows its eleventh character.
 */
export function timeOfDay(iso: string | undefined): string {
  return stamp(iso).slice(11);
}

/** The first ten characters of a commit hash; "—" when there is none or it is empty. */
export function shortSha(sha: string | null | undefined): string {
  return sha === null || sha === undefined || sha === ""
    ? "—"
    : sha.slice(0, 10);
}

/**
 * The first ten characters of a commit hash as given: an empty hash stays empty, as the inbox's
 * copy said it. `shortSha` says "—" for it.
 */
export function shaPrefix(sha: string): string {
  return sha.slice(0, 10);
}

export interface Actor {
  /** True only when the log says a person typed it in an interactive terminal. */
  readonly person: boolean;
  readonly text: string;
}

const SCRIPTED_CHANNEL = /(^|[-_ ])(script|test|benchmark|ci|bot)([-_ ]|$)/i;
const SCRIPTED_BY = /(^|[-_ ])(script|test|bot|benchmark|operator)([-_ ]|$)/i;

/**
 * Who made a recorded human action (a gate answer, a cancel, a retry), from `by`, `channel` and
 * `interactive` (decision 86). An action by a script, a test, CI or a bot is never called a
 * person's; one the log says nothing about says so. `by` and `channel` are read as words
 * separated by `-`, `_` or a space (decision 128).
 */
export function actor(who: {
  readonly by?: string | undefined;
  readonly channel?: string | undefined;
  readonly interactive?: boolean | undefined;
}): Actor {
  const by = who.by ?? "unknown";
  const channel = who.channel ?? "unknown";
  const scripted =
    who.interactive === false ||
    SCRIPTED_CHANNEL.test(channel) ||
    SCRIPTED_BY.test(by);
  if (scripted) {
    return {
      person: false,
      text: `by ${by} via ${channel} — non-interactive: a script or test operator, not a person at a terminal`,
    };
  }
  if (who.interactive === true) {
    return {
      person: true,
      text: `by ${by} via ${channel}, in an interactive terminal`,
    };
  }
  return {
    person: false,
    text: `by ${by} via ${channel} — whether a person typed it is not recorded`,
  };
}

export const TASK_STATUSES: readonly TaskStatus[] = [
  "queued",
  "running",
  "waiting_gate",
  "waiting_retry",
  "completed",
  "failed",
  "cancelled",
];

const STATUS_LABEL = {
  queued: "queued",
  running: "running",
  waiting_gate: "at a gate",
  waiting_retry: "waiting to run again",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
} satisfies { readonly [S in TaskStatus]: string };

const STATUS_MEANING = {
  queued: "waits for a runtime process to pick it up",
  running:
    "started; its agents and checks work while a runtime process runs it",
  waiting_gate: "waits for a person to answer a gate",
  waiting_retry:
    "a command stage asked to be run again: it waits for the time of its next run and holds no run slot",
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

/**
 * What a `waiting_retry` task's badge says beside its label: when the next run of its command
 * stage is due. Empty when the row holds no due time (another status, or an older event log).
 */
export function retryDueNote(dueAt: string | undefined): string {
  return dueAt === undefined ? "" : `next run ${stamp(dueAt)}`;
}
