/**
 * The readings of pull requests a server keeps in its memory: the last that worked of each, and
 * what became of the newest. Nobody waits for the forge: a request is given what is kept, and
 * where that is too old a new read is begun behind it. Requests that come close together share one
 * call to the forge, so several tabs on one task cost what one does. One that is over, with every
 * check ended, is read once. Nothing is written anywhere.
 */
import type { PullReadFailure } from "./api/pull-requests-types.js";
import type { UiContext } from "./context.js";
import { hasEnded } from "./pull-checks.js";
import { type ForgeReading, readForge } from "./pull-forge.js";

/**
 * How long an answer serves the next request, in ms, from when the forge gave it: under the
 * shortest wait of a page. A read may take longer than this, and is not old when it ends.
 */
const KEEP_MS = 9_000;
/** The same for "too many requests", which asking again makes no better. */
const KEEP_LIMITED_MS = 59_000;
/** The most pull requests kept that can still change; the one read longest ago goes first. */
const MOST_KEPT = 200;

export interface PullRead {
  /** The last reading that worked. */
  readonly reading?: ForgeReading;
  /** The newest read that ended did so without one. */
  readonly failed?: { reason: PullReadFailure; at: string };
  /** The forge is being asked now: `reading` and `failed` are from before. */
  readonly asking: boolean;
}

interface Kept extends PullRead {
  /** When the newest read began, by the server's clock. */
  readonly at: number;
  /** When it ended; while one is under way, when the one before it did. */
  readonly ended?: number;
}

const kept = new WeakMap<UiContext, Map<string, Kept>>();

/** Whether nothing of what was read can change any more: it is over, and so is every check. */
function isFinal({ reading, failed }: PullRead): boolean {
  if (reading === undefined || failed !== undefined) return false;
  const over = reading.state === "merged" || reading.state === "closed";
  return (
    over &&
    reading.head === reading.commit &&
    !reading.unreadGoing &&
    reading.checks.every(hasEnded)
  );
}

function serves(one: Kept, now: number, notBefore: number): boolean {
  // What was read before the task pushed again says nothing of what it pushed.
  if (one.failed === undefined && one.at < notBefore) return false;
  const keep =
    one.failed?.reason === "rate-limited" ? KEEP_LIMITED_MS : KEEP_MS;
  return isFinal(one) || now - (one.ended ?? one.at) < keep;
}

/** What is kept once the forge answered; a read that failed leaves the last good reading. */
async function readAfter(
  ctx: UiContext,
  url: string,
  { at, reading }: Kept,
): Promise<Kept> {
  // Nobody waits for it, so nobody else would hear of an error.
  const answer = await readForge(ctx, url).catch(
    () => ({ failed: "unexpected" }) as const,
  );
  const ended = ctx.now();
  if (!("failed" in answer))
    return { at, ended, reading: answer, asking: false };
  const failed = { reason: answer.failed, at: new Date(at).toISOString() };
  return { at, ended, ...(reading && { reading }), failed, asking: false };
}

/** The last reading of a pull request that worked, however old. The forge is not asked. */
export const lastReading = (
  ctx: UiContext,
  url: string,
): ForgeReading | undefined => kept.get(ctx)?.get(url)?.reading;

/**
 * What is known of a pull request now, at once. Where that was read too long ago, or before
 * `notBefore`, the forge is asked, and a later call has what it said.
 */
export function pullRead(
  ctx: UiContext,
  url: string,
  notBefore: number,
): PullRead {
  const mine = kept.get(ctx) ?? new Map<string, Kept>();
  kept.set(ctx, mine);
  const now = ctx.now();
  const last = mine.get(url);
  if (last !== undefined && (last.asking || serves(last, now, notBefore)))
    return last;
  const next: Kept = { ...last, at: now, asking: true };
  // At the end of the map: the first of it is the one read longest ago.
  mine.delete(url);
  mine.set(url, next);
  const changing = [...mine].filter(([, one]) => !isFinal(one));
  for (const [oldest] of changing.slice(0, -MOST_KEPT)) mine.delete(oldest);
  void readAfter(ctx, url, next).then((read) => {
    // Unless it was let go meanwhile, for ones that were read since.
    if (mine.get(url) === next) mine.set(url, read);
  });
  return next;
}
