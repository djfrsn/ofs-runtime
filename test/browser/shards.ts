/**
 * Deals the files of the browser suite to the runners of CI by the time each took there
 * (`quality/shards.ts`), when the suite is run with `--shard`. The times are in `weights.json`
 * beside this file, written from a report of the whole suite on CI by
 * `node quality/time.ts weights <report.json>`. A file that is not in it counts as a middling
 * one, so a new file needs no line there, and old numbers cost balance, never a test.
 */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { z } from "zod";
import { dealShards } from "../../quality/shards.ts";

const WEIGHTS = z
  .record(z.string(), z.number())
  .parse(
    JSON.parse(
      readFileSync(new URL("./weights.json", import.meta.url), "utf8"),
    ),
  );

export class ShardsByTime extends BaseSequencer {
  override async shard(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (shard === undefined) return files;
    const named = new Map(
      files.map((spec) => [
        relative(root, spec.moduleId).replaceAll("\\", "/"),
        spec,
      ]),
    );
    const mine = dealShards([...named.keys()], WEIGHTS, shard.count)[
      shard.index - 1
    ];
    return (mine ?? []).flatMap((name) => named.get(name) ?? []);
  }
}
