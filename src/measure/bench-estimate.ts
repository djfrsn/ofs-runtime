import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Json } from "../model/types.js";
import type { Store } from "../exec/store.js";
import { queuedAfter, readBenchRun, type BenchRunState } from "./bench-run.js";
import { isBenchRunId } from "./paths.js";

/**
 * What the trials a run still has will take and cost, by what earlier trials of the same suite and
 * configuration did. Nothing says how many tokens a trial will use, so a configuration that never
 * ran has no number: it comes on top. Reads only.
 */

/** What a configuration's trials that are left will take and cost. */
interface ConfigurationEstimate {
  configuration: string;
  /** Trials that have not ended. */
  left: number;
  /** Earlier trials the numbers are the mean of; 0 for a configuration that never ran. */
  earlier: number;
  /** For all that are left; null when no earlier trial reported one. */
  costUsd: number | null;
  durationMs: number | null;
}

export interface BenchEstimate {
  configurations: ConfigurationEstimate[];
  /** The sum of the configurations that have a number; null when none has. */
  costUsd: number | null;
  /** Agent time, not the time on the clock: trials run side by side. */
  durationMs: number | null;
  /** The configurations with trials left and no known cost, which come on top of `costUsd`. */
  onTop: string[];
}

interface EarlierTrial {
  configuration: string;
  costUsd?: number | undefined;
  durationMs?: number | undefined;
}

/** What is read of a report: one of an earlier version may hold less. */
const Report = z.object({
  suite: z.object({ slug: z.string() }),
  trials: z.array(
    z.object({
      configuration: z.string(),
      ran: z.boolean(),
      durationMs: z.number().optional(),
      usage: z.object({ costUsd: z.number().optional() }).optional(),
    }),
  ),
});

/** The trials in the report of a run that was not queued; none when it cannot be read. */
function reported(folder: string, suite: string): EarlierTrial[] {
  let json: Json;
  try {
    json = JSON.parse(readFileSync(join(folder, "report.json"), "utf8"));
  } catch {
    return [];
  }
  const { data } = Report.safeParse(json);
  if (data?.suite.slug !== suite) return [];
  return data.trials
    .filter((trial) => trial.ran)
    .map(({ configuration, durationMs, usage }) => ({
      configuration,
      durationMs,
      costUsd: usage?.costUsd,
    }));
}

function runFolders(store: Store): string[] {
  try {
    return readdirSync(join(store.paths.dir, "runs")).filter(isBenchRunId);
  } catch {
    return []; // No run wrote a file yet.
  }
}

/** Every trial of the suite that ran, in every run of the factory. */
function earlierTrials(store: Store, suite: string): EarlierTrial[] {
  const queued = queuedAfter(store, 0).map(({ runId }) => runId);
  const known = new Set(queued);
  const logged = queued
    .map((runId) => readBenchRun(store, runId))
    .filter((run) => run?.plan.suite.slug === suite)
    .flatMap((run) => run?.attempts ?? [])
    .flatMap(({ ended }) => (ended?.ran === true ? [ended] : []));
  const files = runFolders(store)
    .filter((runId) => !known.has(runId))
    .flatMap((runId) => reported(join(store.paths.dir, "runs", runId), suite));
  return [...logged, ...files];
}

const meanOf = (values: readonly (number | undefined)[]): number | null => {
  const known = values.filter((value) => value !== undefined);
  return known.length === 0
    ? null
    : known.reduce((sum, value) => sum + value, 0) / known.length;
};

const sumOf = (values: readonly (number | null)[]): number | null => {
  const known = values.filter((value) => value !== null);
  return known.length === 0
    ? null
    : known.reduce((sum, value) => sum + value, 0);
};

/** What is left of the run; all of it before its first trial, nothing after its end. */
export function estimateOf(
  store: Store,
  run: Pick<BenchRunState, "plan" | "trials" | "endedAt">,
): BenchEstimate {
  const { plan, trials } = run;
  const earlier = earlierTrials(store, plan.suite.slug);
  const configurations = plan.configurations.map(
    (configuration): ConfigurationEstimate => {
      const left =
        run.endedAt === undefined
          ? trials.filter(
              (t) => t.configuration === configuration && t.state !== "ended",
            ).length
          : 0;
      const mine = earlier.filter((t) => t.configuration === configuration);
      const cost = meanOf(mine.map((t) => t.costUsd));
      const duration = meanOf(mine.map((t) => t.durationMs));
      return {
        configuration,
        left,
        earlier: mine.length,
        costUsd: cost === null ? null : cost * left,
        durationMs: duration === null ? null : duration * left,
      };
    },
  );
  return {
    configurations,
    costUsd: sumOf(configurations.map((c) => c.costUsd)),
    durationMs: sumOf(configurations.map((c) => c.durationMs)),
    onTop: configurations
      .filter((c) => c.left > 0 && c.costUsd === null)
      .map((c) => c.configuration),
  };
}
