/** What the page says of a pull request and its checks: counts, states, ages and reasons, in words. */
import type { PullCheckLook } from "../../kit/pull-checks.tsx";
import type { CheckData, LivePull, ReadingData } from "./pull-reads.ts";
import { durationText } from "./words.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const shortCommit = (commit: string) => commit.slice(0, 7);

const two = (part: number) => String(part).padStart(2, "0");

/** `18s`, `1m 02s`, `1h 04m`: its last part always takes the same room. */
function tookText(ms: number): string {
  const whole = Math.max(0, Math.floor(ms / SECOND));
  const minutes = Math.floor(whole / 60);
  if (minutes >= 60)
    return `${Math.floor(minutes / 60)}h ${two(minutes % 60)}m`;
  return minutes > 0 ? `${minutes}m ${two(whole % 60)}s` : `${whole}s`;
}

/** `4s ago`, and from a minute on to the minute. */
export const agoWords = (ms: number) => {
  const span = Math.max(0, ms);
  return `${durationText(span < MINUTE ? span : span - (span % MINUTE))} ago`;
};

/** How long a check took, or has taken `at` that time; empty where the forge does not say. */
export function checkTime(check: CheckData, at: number): string {
  const from = Date.parse(check.startedAt ?? "");
  const to = check.state === "running" ? at : Date.parse(check.endedAt ?? "");
  return Number.isNaN(to - from) ? "" : tookText(to - from);
}

export const CHECK_STATE = {
  failed: { word: "Failed", look: "fail" },
  stopped: { word: "Stopped", look: "stopped" },
  running: { word: "Running", look: "live" },
  queued: { word: "Queued", look: "wait" },
  expected: { word: "Pending", look: "wait" },
  passed: { word: "Passed", look: "ok" },
  skipped: { word: "Skipped", look: "stopped" },
} satisfies Record<CheckData["state"], { word: string; look: PullCheckLook }>;

/** What stands after a check's name; its state is said at the end of its row. */
export const checkDetail = (check: CheckData) =>
  [
    check.required ? "Required" : undefined,
    check.state === "expected" ? undefined : check.detail,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");

/** Why there is no ring and no count; undefined where there is something to count. */
export function noCount(reading: ReadingData): string | undefined {
  if (reading.standing === "behind") return "Pending";
  if (reading.unread > 0) return undefined;
  if (reading.checks.length === 0) return "No checks";
  return reading.checks.every(({ state }) => state === "skipped")
    ? "All skipped"
    : undefined;
}

const some = (many: number, word: string) =>
  many === 0 ? [] : [`${many} ${word}`];

/** Who ran them: `GitHub Actions`; two by name, more by their number. */
function runBy({ checks }: ReadingData): readonly string[] {
  const names = [...new Set(checks.flatMap(({ by }) => by ?? []))];
  if (names.length === 0) return [];
  return [names.length > 2 ? `${names.length} services` : names.join(", ")];
}

/** What the count does not say: `1 failed · 1 running · GitHub Actions`; empty where that is nothing. */
export function othersWords(reading: ReadingData): string {
  if (reading.standing === "behind") return "";
  const count = (...states: readonly CheckData["state"][]) =>
    reading.checks.filter(({ state }) => states.includes(state)).length;
  return [
    ...some(count("failed"), "failed"),
    ...some(count("stopped"), "stopped"),
    ...some(count("running"), "running"),
    ...some(count("queued", "expected"), "waiting"),
    ...some(reading.unread, "not read"),
    ...runBy(reading),
  ].join(" · ");
}

/**
 * Whether the change landed. One the runtime landed by its own push leaves a pull request the forge
 * calls closed: the log knows better.
 */
export function isLanded({ pull }: LivePull): boolean {
  const state = pull?.reading?.state;
  return (
    pull?.landed !== undefined && (state === undefined || state === "closed")
  );
}

const REASONS = new Map([
  ["no-gh", "the GitHub CLI (gh) was not found on this machine"],
  ["signed-out", "gh is not signed in to the forge on this machine"],
  [
    "rate-limited",
    "the forge takes no more requests from this sign-in for now",
  ],
  [
    "not-readable",
    "the repository cannot be read with this machine's gh sign-in",
  ],
  ["offline", "the forge could not be reached"],
  ["timeout", "the forge did not answer in time"],
  ["no-address", "its address is not one that gh can read"],
  ["config", "the machine config cannot be used"],
  ["server", "the control room's server did not answer"],
  ["older", "this server is of a version that does not read the forge"],
]);

/** Why there is nothing newer, as the end of a sentence. */
export const reasonWords = (problem: string) =>
  REASONS.get(problem) ?? "the forge's answer could not be understood";
