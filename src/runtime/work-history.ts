/**
 * What the work pool learns from the runs it measured (D-work-pool-8, D-work-pool-10). Pure:
 * `work-pool.ts` keeps the rows.
 */

/** How many keys are kept, how many runs of each, and for how long. */
export const KEEP_KEYS = 200;
export const KEEP_RUNS = 20;
export const KEEP_MS = 14 * 24 * 60 * 60 * 1000;

/** A key's width is trusted from this many measured runs, */
const TRUSTED_RUNS = 3;
/** of at least this long (a shorter run is mostly its own start), */
const MIN_WALL_MS = 2000;
/** read as this percentile of the last `WIDTH_RUNS`. */
const WIDTH_PERCENTILE = 0.9;
const WIDTH_RUNS = 10;

const MAX_WORDS = 8;
const MAX_KEY = 120;

/**
 * The key of an `ofs exec` command: its words, with every word that names a path written as
 * `<path>` and a run of paths as one, at most eight words. `npx vitest run a.test.ts b.test.ts`
 * and `npx vitest run c.test.ts` are one command measured twice; `npx vitest run` is another.
 * `isPath` says whether a word names something that exists; a word with a separator in it is a
 * path either way. The program itself is never one.
 */
export function execKey(
  words: readonly string[],
  isPath: (word: string) => boolean = () => false,
): string {
  const out: string[] = [];
  words.forEach((word, index) => {
    const path =
      index > 0 &&
      !word.startsWith("-") &&
      (/[/\\]/.test(word) || isPath(word));
    const text = path ? "<path>" : word.replaceAll(/\s+/g, " ");
    if (text === "<path>" && out.at(-1) === "<path>") return;
    out.push(text);
  });
  return out.slice(0, MAX_WORDS).join(" ").slice(0, MAX_KEY);
}

/** One measured run, as the width is read from it. */
export interface Sample {
  wallMs: number;
  cpuMs: number | undefined;
}

/**
 * The units a command is charged from its runs, newest first: the 90th percentile of processor
 * time over wall time over the last ten that were measured and long enough, rounded up, at
 * least 1. Undefined until three such runs exist.
 */
export function learnedWidth(runs: readonly Sample[]): number | undefined {
  const widths: number[] = [];
  for (const run of runs) {
    if (run.cpuMs === undefined || run.wallMs < MIN_WALL_MS) continue;
    // A time that is no number teaches nothing: one in the sort would move the percentile.
    if (!Number.isFinite(run.cpuMs) || !Number.isFinite(run.wallMs)) continue;
    widths.push(run.cpuMs / run.wallMs);
    if (widths.length === WIDTH_RUNS) break;
  }
  if (widths.length < TRUSTED_RUNS) return undefined;
  widths.sort((a, b) => a - b);
  const at = Math.min(
    widths.length - 1,
    Math.ceil(WIDTH_PERCENTILE * widths.length) - 1,
  );
  // A hundredth under a whole number is that number: 3.004 processes are three.
  return Math.max(1, Math.ceil((widths[at] ?? 1) - 0.05));
}
