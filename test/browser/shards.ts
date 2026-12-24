/**
 * Deals the files of the browser suite to the runners of CI by the time each took there
 * (`test/helpers/shards-by-time.ts`). The times are in `weights.json` beside this file.
 */
import { shardsByTime } from "../helpers/shards-by-time.ts";

export const ShardsByTime = shardsByTime(
  new URL("./weights.json", import.meta.url),
);
