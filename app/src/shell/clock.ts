/** The time a page counts from: the server's, carried on between two answers. */
import { useMemo, useSyncExternalStore } from "react";

const SECOND = 1000;

/** The one beat of the page: everything that counts reads the same second, and at the same moment. */
const readers = new Set<() => void>();
let beating: ReturnType<typeof setInterval> | undefined;
let beatAt = 0;

function onBeat(read: () => void): () => void {
  readers.add(read);
  beating ??= setInterval(() => {
    beatAt = Date.now();
    for (const each of readers) each();
  }, SECOND);
  return () => {
    readers.delete(read);
    if (readers.size > 0) return;
    clearInterval(beating);
    beating = undefined;
  };
}

/** This machine's time at the last beat; while nothing counts, or the machine slept, the time it is. */
function lastBeat(): number {
  const now = Date.now();
  if (now < beatAt || now - beatAt > 2 * SECOND) beatAt = now;
  return beatAt;
}

const never = () => () => undefined;

/**
 * The server's time, carried on by this machine's clock since the answer came: a time that counts
 * down goes on between two answers. Each second it is read again. What is drawn some time after the
 * answer came says when that was (`useCameAt`): else it counts from its own beginning. What has ended does
 * not go on (`goes`), and is not read again. Two places that count from one answer never differ.
 */
export function useClock(now: string, cameAt?: number, goes = true): number {
  const from = useMemo(
    () => ({
      server: Date.parse(now) || Date.now(),
      here: cameAt ?? Date.now(),
    }),
    [now, cameAt],
  );
  const beat = useSyncExternalStore(goes ? onBeat : never, lastBeat);
  // In whole seconds since the answer: a span of `3m` reads `3m` until a second has gone.
  const seconds = Math.max(0, Math.floor((beat - from.here) / SECOND));
  return from.server + seconds * SECOND;
}

/** When the answer of this time came, by this machine's clock: for what is not drawn at once. */
export const useCameAt = (now: string): number =>
  useMemo(() => ({ now, at: Date.now() }), [now]).at;

/** The same, as the server writes a time: for what words a span from two such times. */
export const useClockTime = (now: string): string =>
  new Date(useClock(now)).toISOString();
