/** The time a page counts from: the server's, carried on between two answers. */
import { useEffect, useMemo, useState } from "react";

const SECOND = 1000;

/**
 * The server's time, carried on by this machine's clock since the answer came: a time that counts
 * down goes on between two answers. Each second it is read again. What is drawn some time after the
 * answer came says when that was (`useCameAt`): else it counts from its own beginning. What has ended does
 * not go on (`goes`), and is not read again.
 */
export function useClock(now: string, cameAt?: number, goes = true): number {
  const from = useMemo(
    () => ({
      server: Date.parse(now) || Date.now(),
      here: cameAt ?? Date.now(),
    }),
    [now, cameAt],
  );
  const [, beat] = useState(0);
  useEffect(() => {
    if (!goes) return;
    const beating = setInterval(() => beat((count) => count + 1), SECOND);
    return () => clearInterval(beating);
  }, [goes]);
  // In whole seconds since the answer: a span of `3m` reads `3m` until a second has gone.
  const seconds = Math.floor((Date.now() - from.here) / SECOND);
  return from.server + seconds * SECOND;
}

/** When the answer of this time came, by this machine's clock: for what is not drawn at once. */
export const useCameAt = (now: string): number =>
  useMemo(() => ({ now, at: Date.now() }), [now]).at;

/** The same, as the server writes a time: for what words a span from two such times. */
export const useClockTime = (now: string): string =>
  new Date(useClock(now)).toISOString();
