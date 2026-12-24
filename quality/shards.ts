/**
 * Which runner of CI gets which file of the browser suite (docs/quality.md, "The browser suite
 * runs after the merge"). Vitest's own `--shard` deals the files by a hash of their paths and
 * counts files, not time: with four runners one of them got both of the suite's longest files
 * and a third of its time. Here the files are dealt by what each took in a run on CI, the
 * longest first, each to the runner that has the least so far. Pure functions; the sequencer in
 * test/browser/shards.ts reads the files.
 */

/** Seconds a file took on CI, by its path from the repository's root. */
export type Weights = Readonly<Record<string, number>>;

/** What a file that is not in the weights is taken to weigh: the middle one of those that are. */
function middle(weights: Weights): number {
  const known = Object.values(weights).toSorted((a, b) => a - b);
  return known[Math.floor(known.length / 2)] ?? 1;
}

/**
 * The files of each of `count` runners. The same for the same files in any order, so that every
 * runner works it out alike and each file runs on exactly one.
 */
export function dealShards(
  files: readonly string[],
  weights: Weights,
  count: number,
): string[][] {
  const unknown = middle(weights);
  const weigh = (file: string) => weights[file] ?? unknown;
  const shards = Array.from({ length: count }, () => ({
    files: new Array<string>(),
    seconds: 0,
  }));
  const longestFirst = files.toSorted(
    (a, b) => weigh(b) - weigh(a) || (a < b ? -1 : a > b ? 1 : 0),
  );
  for (const file of longestFirst) {
    let least = shards[0];
    for (const shard of shards) {
      if (least === undefined || shard.seconds < least.seconds) least = shard;
    }
    if (least === undefined) break;
    least.files.push(file);
    least.seconds += weigh(file);
  }
  return shards.map((shard) => shard.files);
}
