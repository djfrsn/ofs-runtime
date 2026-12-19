/**
 * Formatting the task page needs and `format.ts` does not offer (or does not export), in the words
 * of the current page's `src/ui/web/format.ts`. Candidates for `format.ts`. Missing is never zero.
 */

export function money(usd: number): string {
  if (usd === 0) return "$0.00";
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  if (Math.abs(usd) < 100) return `$${usd.toFixed(2)}`;
  return `$${Math.round(usd).toLocaleString("en-US")}`;
}

/** A token count: "820", "8.2k", "34k", "1.2M"; `null` is "not reported". */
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
  const hours = Math.floor(m / 60);
  if (hours < 24) return `${hours}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local date and time to the second: "2026-03-02 09:15:04"; "—" when there is none. */
export function stamp(iso: string | undefined): string {
  if (iso === undefined) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return `${day} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Local time of day: "09:15:04". */
export function timeOfDay(iso: string | undefined): string {
  return stamp(iso).slice(11);
}

/** Time since `iso` on the server's clock `now`; "—" when there is no time. */
export function since(iso: string | undefined, now: string): string {
  if (iso === undefined) return "—";
  return duration(Date.parse(now) - Date.parse(iso));
}

export function shortSha(sha: string | undefined): string {
  return sha === undefined || sha === "" ? "—" : sha.slice(0, 10);
}

/** A size in bytes, as the current page says it: "512 B", "3.4 KB". */
export function byteSize(size: number): string {
  return size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`;
}

export interface Actor {
  readonly person: boolean;
  readonly text: string;
}

const SCRIPTED_CHANNEL = /(^|[-_ ])(script|test|benchmark|ci|bot)([-_ ]|$)/i;
const SCRIPTED_BY = /(^|[-_ ])(script|test|bot|benchmark|operator)([-_ ]|$)/i;

/**
 * Who made a recorded human action (a gate answer, a cancel, a retry), from `by`, `channel` and
 * `interactive`. An answer by a script, a test, CI or a bot is never called a person; one the log
 * says nothing about says so. The same rule as `actor` in `src/ui/web/format.ts`.
 */
export function actor(
  by: string | undefined,
  channel: string | undefined,
  interactive: boolean | undefined,
): Actor {
  const who = by ?? "unknown";
  const via = channel ?? "unknown";
  const scripted =
    interactive === false ||
    SCRIPTED_CHANNEL.test(via) ||
    SCRIPTED_BY.test(who);
  if (scripted) {
    return {
      person: false,
      text: `by ${who} via ${via} — non-interactive: a script or test operator, not a person at a terminal`,
    };
  }
  if (interactive === true) {
    return {
      person: true,
      text: `by ${who} via ${via}, in an interactive terminal`,
    };
  }
  return {
    person: false,
    text: `by ${who} via ${via} — whether a person typed it is not recorded`,
  };
}
