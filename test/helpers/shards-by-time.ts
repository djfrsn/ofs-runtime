/**
 * Deals the files of a suite to the runners of CI by the time each took there
 * (`quality/shards.ts`), when the suite is run with `--shard`. The times are in a file of weights,
 * written from a report of the whole suite on CI by `node quality/time.ts weights <report.json>`.
 * A file that is not in it counts as a middling one, so a new file needs no line there, and old
 * numbers cost balance, never a test.
 *
 * A file that two projects run (the server tests of `test/ui`) goes to one runner with both of
 * its runs: the reports of the runners then never hold one file twice between them, which is how
 * `node quality/time.ts merge` tells a shard that was given twice.
 */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { z } from "zod";
import { dealShards, type Weights } from "../../quality/shards.ts";

const WeightsFile = z.record(z.string(), z.number());

/** The weights in `file`. */
export function readWeights(file: URL): Weights {
  return WeightsFile.parse(JSON.parse(readFileSync(file, "utf8")));
}

/**
 * What one runner of `count` runs of `specs`: the files dealt to it, each with every run it has
 * in `specs` (one for each project that runs it).
 */
export function shareOf<Spec extends { readonly moduleId: string }>(
  specs: readonly Spec[],
  root: string,
  weights: Weights,
  shard: { readonly index: number; readonly count: number },
): Spec[] {
  const named = new Map<string, Spec[]>();
  for (const spec of specs) {
    const name = relative(root, spec.moduleId).replaceAll("\\", "/");
    named.set(name, [...(named.get(name) ?? []), spec]);
  }
  const mine = dealShards([...named.keys()], weights, shard.count)[
    shard.index - 1
  ];
  return (mine ?? []).flatMap((name) => named.get(name) ?? []);
}

/** A sequencer that deals by the weights in `file`. */
export function shardsByTime(file: URL): typeof BaseSequencer {
  const weights = readWeights(file);
  return class ShardsByTime extends BaseSequencer {
    override async shard(
      files: TestSpecification[],
    ): Promise<TestSpecification[]> {
      const { root, shard } = this.ctx.config;
      return shard === undefined ? files : shareOf(files, root, weights, shard);
    }
  };
}
