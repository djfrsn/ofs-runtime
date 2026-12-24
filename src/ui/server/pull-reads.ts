/**
 * The readings of pull requests a server keeps in its memory: the last that worked of each, and
 * what became of the newest. Requests that come close together share one call to the forge, so
 * several tabs on one task cost what one does. Nothing is written anywhere.
 */
import type { PullReadFailure } from "./api/pull-requests-types.js";
import type { UiContext } from "./context.js";
import { type ForgeReading, readForge } from "./pull-forge.js";

/** How long an answer serves the next request, in ms: just under the shortest wait of a page. */
const KEEP_MS = 9_000;
/** The same for "too many requests", which asking again makes no better. */
const KEEP_LIMITED_MS = 59_000;
/** The most pull requests kept; the one read longest ago goes first. */
const MOST_KEPT = 200;

export interface PullRead {
  /** The last reading that worked. */
  reading?: ForgeReading;
  failed?: { reason: PullReadFailure; at: string };
}

interface Kept extends PullRead {
  /** When the newest read began, by the server's clock. */
  at: number;
  /** The read under way. */
  pending?: Promise<PullRead>;
}

const kept = new WeakMap<UiContext, Map<string, Kept>>();

const serves = (one: Kept, now: number, notBefore: number) =>
  now - one.at <
    (one.failed?.reason === "rate-limited" ? KEEP_LIMITED_MS : KEEP_MS) &&
  // What was read before the task pushed again says nothing of what it pushed.
  (one.failed !== undefined || one.at >= notBefore);

async function read(ctx: UiContext, url: string, one: Kept): Promise<PullRead> {
  const answer = await readForge(ctx, url);
  if ("failed" in answer)
    one.failed = { reason: answer.failed, at: new Date(one.at).toISOString() };
  else {
    one.reading = answer;
    delete one.failed;
  }
  return one;
}

/** What the forge says of a pull request: asked now, or a moment ago and not before `notBefore`. */
export function pullRead(
  ctx: UiContext,
  url: string,
  notBefore: number,
): Promise<PullRead> {
  const mine = kept.get(ctx) ?? new Map<string, Kept>();
  kept.set(ctx, mine);
  const now = ctx.now();
  const last = mine.get(url);
  if (last?.pending !== undefined) return last.pending;
  if (last !== undefined && serves(last, now, notBefore))
    return Promise.resolve(last);
  const next: Kept = { ...last, at: now };
  // At the end of the map: the first of it is the one read longest ago.
  mine.delete(url);
  mine.set(url, next);
  for (const oldest of mine.keys()) {
    if (mine.size <= MOST_KEPT) break;
    mine.delete(oldest);
  }
  next.pending = read(ctx, url, next).finally(() => {
    delete next.pending;
  });
  return next.pending;
}
