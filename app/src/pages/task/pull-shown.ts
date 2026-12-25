/**
 * The pull request of this page as the one mark of it shows it (`kit/pull-mark.tsx`), made from the
 * forge's own answer for as long as there is one, and how old that answer is.
 */
import { shownPull } from "../../data/pulls.ts";
import type { ShownPull } from "../../kit/pull-mark.tsx";
import { useClock } from "../../shell/clock.ts";
import type { CheckData, LivePull, ReadingData } from "./pull-reads.ts";
import { agoWords, isLanded } from "./pull-words.ts";

/**
 * The server's time now, in whole seconds since it answered and read again each second. A card that
 * is opened long after the answer came says how old it is, not how long the card is open.
 */
export function useNow({ answered }: LivePull): number {
  const beat = useClock("");
  if (answered === undefined) return beat;
  const since = Math.max(0, Date.now() - answered.here);
  return answered.now + since - (since % 1000);
}

/** The longest a reading is shown while a page goes on asking, with a check under way and without. */
const OLD_GOING_MS = 25_000;
const OLD_MS = 75_000;

const GOING: ReadonlySet<CheckData["state"]> = new Set([
  "running",
  "queued",
  "expected",
]);

/** `read 5m ago` of a reading that may no longer hold and is not known to have failed since. */
export function useOld(live: LivePull): string | undefined {
  const now = useNow(live);
  const reading = live.pull?.reading;
  if (reading === undefined || live.problem !== undefined) return undefined;
  const going = reading.checks.some(({ state }) => GOING.has(state));
  if (!going && (reading.state === "merged" || reading.state === "closed"))
    return undefined;
  const age = now - Date.parse(reading.readAt);
  return age > (going ? OLD_GOING_MS : OLD_MS)
    ? `read ${agoWords(age)}`
    : undefined;
}

/**
 * The checks the mark counts. None of an older commit stands for the newer one, and of a reading
 * that may no longer hold, what was under way then is not known now.
 */
function checksOf(reading: ReadingData, stale: boolean) {
  if (reading.standing === "behind") return {};
  const { checks, unread } = reading;
  const known = stale
    ? checks.filter(({ state }) => !GOING.has(state))
    : checks;
  return { checks: known, unread: unread + checks.length - known.length };
}

/** What the log says of it, for as long as the forge has not answered. */
interface LoggedPull {
  readonly url: string;
  readonly number: number;
  readonly draft?: boolean | undefined;
  readonly head?: string | undefined;
  readonly base?: string | undefined;
  /** When it stood so. */
  readonly at?: string | undefined;
}

export function useShownPull(live: LivePull, logged: LoggedPull): ShownPull {
  const now = useNow(live);
  const stale = useOld(live) !== undefined || live.problem !== undefined;
  const reading = live.pull?.reading;
  const { draft, ...named } = logged;
  return shownPull(
    {
      ...named,
      state: isLanded(live)
        ? "merged"
        : (reading?.state ?? (draft === true ? "draft" : "open")),
      ...(reading !== undefined && {
        at: reading.readAt,
        title: reading.title,
        changes: reading.changes,
        ...checksOf(reading, stale),
      }),
    },
    new Date(now).toISOString(),
  );
}
