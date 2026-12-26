/**
 * Deals the files of the browser suite to the runners of CI by the time each took there
 * (`test/helpers/shards-by-time.ts`). The times are in `weights.json` beside this file. The files of
 * a run also start in the order of these times, the longest first: a long one that starts last is
 * waited for alone.
 */
import type { TestSpecification } from "vitest/node";
import {
  readWeights,
  shardsByTime,
  shareOf,
} from "../helpers/shards-by-time.ts";

const FILE = new URL("./weights.json", import.meta.url);
const WEIGHTS = readWeights(FILE);

export class ShardsByTime extends shardsByTime(FILE) {
  override async sort(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    // What one runner of one is dealt: all of them, the longest first.
    const all = { index: 1, count: 1 };
    return shareOf(files, this.ctx.config.root, WEIGHTS, all);
  }
}
