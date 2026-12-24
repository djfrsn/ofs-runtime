/** The time a page counts from: the server's, carried on between two answers. */
import { useEffect, useMemo, useState } from "react";

const SECOND = 1000;

/**
 * The server's time, carried on by this machine's clock since the answer came: a time that counts
 * down goes on between two answers. Each second it is read again.
 */
export function useClock(now: string): number {
  const from = useMemo(
    () => ({ server: Date.parse(now) || Date.now(), here: Date.now() }),
    [now],
  );
  const [, beat] = useState(0);
  useEffect(() => {
    const beating = setInterval(() => beat((count) => count + 1), SECOND);
    return () => clearInterval(beating);
  }, []);
  // In whole seconds since the answer: a span of `3m` reads `3m` until a second has gone.
  const seconds = Math.floor((Date.now() - from.here) / SECOND);
  return from.server + seconds * SECOND;
}

/** The same, as the server writes a time: for what words a span from two such times. */
export const useClockTime = (now: string): string =>
  new Date(useClock(now)).toISOString();
