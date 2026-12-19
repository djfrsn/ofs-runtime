/** Formatting numbers, money, times and statuses for display. Missing is never shown as zero. */
import type { CostView, TaskStatus } from "../server/api-types.js";

export function money(usd: number): string {
  if (usd === 0) return "$0.00";
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  if (Math.abs(usd) < 100) return `$${usd.toFixed(2)}`;
  return `$${Math.round(usd).toLocaleString("en-US")}`;
}

/**
 * What a gap in a cost is, in words: the same ones the Numbers view uses for its "Turns that
 * reported no cost", so a reader meets one phrase and not two.
 */
export function turnsWithNoCost(n: number): string {
  return `${plural(n, "turn")} reported no cost`;
}

/**
 * A cost with its gaps: "$1.20", "$1.20 · 2 turns reported no cost", "not reported", or "no turns".
 */
export function costText(cost: CostView): { main: string; note?: string } {
  const turns = cost.reported + cost.notReported;
  if (turns === 0) return { main: "—", note: "no agent turns" };
  if (cost.usd === null)
    return { main: "not reported", note: turnsWithNoCost(cost.notReported) };
  if (cost.notReported > 0)
    return { main: money(cost.usd), note: turnsWithNoCost(cost.notReported) };
  return { main: money(cost.usd) };
}

export function tokens(n: number | null): string {
  if (n === null) return "not reported";
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** A duration: "45s", "12m", "3h 05m", "2d 4h". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const hrs = Math.floor(m / 60);
  if (hrs < 24) return `${hrs}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}

/** Time since `iso`, measured on the server's clock `now`. */
export function age(iso: string | undefined, now: string): string {
  if (iso === undefined) return "—";
  return duration(Date.parse(now) - Date.parse(iso));
}

/** Local date and time, to the second: "2026-03-02 09:15:04". */
export function stamp(iso: string | undefined): string {
  if (iso === undefined) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Local time of day: "09:15:04". */
export function clock(iso: string | undefined): string {
  return stamp(iso).slice(11);
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  queued: "queued",
  running: "running",
  waiting_gate: "at a gate",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

/** What each status means, in words. */
export const STATUS_MEANING: Record<TaskStatus, string> = {
  queued: "waits for a runtime process to pick it up",
  running:
    "started; its agents and checks work while a runtime process runs it",
  waiting_gate: "waits for a person to answer a gate",
  completed: "reached the end of its blueprint",
  failed: "stopped on an error or a limit; ofs retry continues it",
  cancelled: "stopped by a person; it does not continue",
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status as TaskStatus] ?? status;
}

export function statusMeaning(status: string): string {
  return (
    STATUS_MEANING[status as TaskStatus] ??
    "a status this version does not know"
  );
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function shortSha(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 10) : "—";
}

/**
 * Who made a recorded human action (a gate answer, a cancel, a retry), from `by`, `channel` and
 * `interactive` (decision 86). An answer by a script, a test, CI or a bot is never called a
 * person; one the log says nothing about says so.
 *
 * `by` and `channel` are read as words separated by `-`, `_` or a space, so `ci-runner` and
 * `bot-api` count as much as `ci` and `bot` do. The rule itself is `isPersonAction` in
 * `src/numbers/gates.ts`, which the page cannot import (it compiles on its own); the two are the
 * same test and `test/ui/numbers.test.ts` fails if they ever disagree.
 */
export function actor(who: {
  by?: unknown;
  channel?: unknown;
  interactive?: unknown;
}): { person: boolean; text: string } {
  const by = typeof who.by === "string" ? who.by : "unknown";
  const channel = typeof who.channel === "string" ? who.channel : "unknown";
  const interactive = who.interactive;
  const scripted =
    interactive === false ||
    /(^|[-_ ])(script|test|benchmark|ci|bot)([-_ ]|$)/i.test(channel) ||
    /(^|[-_ ])(script|test|bot|benchmark|operator)([-_ ]|$)/i.test(by);
  if (scripted)
    return {
      person: false,
      text: `by ${by} via ${channel} — non-interactive: a script or test operator, not a person at a terminal`,
    };
  if (interactive === true)
    return {
      person: true,
      text: `by ${by} via ${channel}, in an interactive terminal`,
    };
  return {
    person: false,
    text: `by ${by} via ${channel} — whether a person typed it is not recorded`,
  };
}
