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
  expected: { word: "Waiting", look: "wait" },
  passed: { word: "Passed", look: "ok" },
  skipped: { word: "Skipped", look: "stopped" },
} satisfies Record<CheckData["state"], { word: string; look: PullCheckLook }>;

/** What stands after a check's name. */
export const checkDetail = (check: CheckData) =>
  [
    check.required ? "Required" : undefined,
    check.state === "expected" ? "has not reported yet" : check.detail,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");

/** How the checks stand: how many passed of how many, and what is to be said of the others. */
interface Tally {
  /** `2 of 3`; undefined where there is nothing to count. */
  readonly passed: string | undefined;
  readonly failed: string | undefined;
  /** `1 running`, `2 waiting`, `1 stopped`, `20 not read`. */
  readonly others: readonly string[];
}

const some = (many: number, word: string) =>
  many === 0 ? [] : [`${many} ${word}`];

/** A skipped check is not counted: it was not to pass, and it did not fail. */
function tallyOf({ checks, unread }: ReadingData): Tally {
  const count = (...states: readonly CheckData["state"][]) =>
    checks.filter(({ state }) => states.includes(state)).length;
  const total = checks.length - count("skipped") + unread;
  return {
    passed: total === 0 ? undefined : `${count("passed")} of ${total}`,
    failed: some(count("failed"), "failed")[0],
    others: [
      ...some(count("stopped"), "stopped"),
      ...some(count("running"), "running"),
      ...some(count("queued", "expected"), "waiting"),
      ...some(unread, "not read"),
    ],
  };
}

const noChecks = (reading: ReadingData) =>
  reading.checks.length > 0
    ? "Every check was skipped"
    : reading.state === "merged" || reading.state === "closed"
      ? "No checks reported"
      : "No checks reported yet";

/** Who ran them: `GitHub Actions`; two by name, more by their number. */
function runBy({ checks }: ReadingData): string | undefined {
  const names = [...new Set(checks.flatMap(({ by }) => by ?? []))];
  return names.length > 2
    ? `${names.length} services`
    : names.join(", ") || undefined;
}

const joined = (parts: readonly (string | undefined)[], by: string) =>
  parts.filter((part) => part !== undefined).join(by);

/** After the heading of the checks: `2 of 3 passed · GitHub Actions`, a failure first. */
export function tallyWords(reading: ReadingData): string {
  if (reading.standing === "behind") return "not reported yet";
  const { passed, failed, others } = tallyOf(reading);
  if (passed === undefined) return noChecks(reading);
  const unread = others.filter((one) => one.endsWith("not read"));
  return joined([failed, `${passed} passed`, ...unread, runBy(reading)], " · ");
}

/** Among the facts: `2 of 3 passed · 1 running`. */
export function factWords(reading: ReadingData): string {
  if (reading.standing === "behind") return "Not reported yet";
  const { passed, failed, others } = tallyOf(reading);
  if (passed === undefined) return noChecks(reading);
  return joined([`${passed} passed`, failed, ...others], " · ");
}

/** In a sentence: `2 of 3 checks passed, 1 running`. */
export function checksWords(reading: ReadingData): string {
  if (reading.standing === "behind") return "checks not reported yet";
  const { passed, failed, others } = tallyOf(reading);
  if (passed === undefined) return noChecks(reading).toLowerCase();
  return joined([`${passed} checks passed`, failed, ...others], ", ");
}

const STATE_WORD = {
  draft: "Draft",
  open: "Open",
  merged: "Merged",
  closed: "Closed",
} satisfies Record<ReadingData["state"], string>;

/**
 * How the pull request stands, in a word; undefined where nobody read it. A change the runtime
 * landed by its own push leaves a pull request the forge calls closed: the log knows better.
 */
export function pullWord({ pull }: LivePull): string | undefined {
  const state = pull?.reading?.state;
  if (pull?.landed !== undefined && (state === undefined || state === "closed"))
    return "Landed";
  return state && STATE_WORD[state];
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
