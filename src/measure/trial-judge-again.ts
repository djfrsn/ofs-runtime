import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AgentDriver } from "../model/types.js";
import type { Actor } from "../exec/actor.js";
import type { Store } from "../exec/store.js";
import { benchRunDir } from "./paths.js";
import type { TrialRecord } from "./report.js";
import type { BenchSuite, BenchTask } from "./suite.js";
import { changeText } from "./trial-change.js";
import { judgeCorrectness } from "./trial-judge.js";
import { keepRecord, patchFolder } from "./trial-keep.js";
import { partNames } from "./trial-workspace.js";

/**
 * The verdict of a trial whose judge was at its usage limit when the trial ended. The judge reads
 * what the trial kept: its patches, its record and its task in the benchmark store. No agent runs
 * and no check is run again.
 */

interface JudgeAgain {
  suite: Pick<BenchSuite, "judgeModel">;
  task: BenchTask;
  store: Store;
  judgeDriver?: AgentDriver;
  harnessType: string;
  runId: string;
  index: number;
  actor?: Actor | undefined;
  /** The runner quits: what its judge answers after that is not kept. */
  quit?: AbortSignal | undefined;
}

/** Judges the trial of `record` and writes the record again; false while the limit still stands. */
export async function judgeTrialAgain(
  ctx: JudgeAgain,
  record: TrialRecord,
): Promise<boolean> {
  // A runner that was killed after this write left the record with its verdict.
  if (record.judge.limitedBy === undefined) return true;
  const runDir = benchRunDir(ctx.store.paths, ctx.runId);
  const folder = patchFolder(runDir, ctx.index);
  const patches = partNames(ctx.task.refs).map(({ name, key }) => ({
    name,
    key,
    file: join(folder, `${name}.patch`),
  }));
  const { taskId = "" } = record;
  const before = record.judge.notRun;
  const again: TrialRecord = {
    ...record,
    errors: record.errors.filter((error) => error !== before),
  };
  again.judge = patches.every(({ file }) => existsSync(file))
    ? await judgeCorrectness(
        ctx,
        changeText({ patches }),
        taskId,
        again,
        ctx.store.getTask(taskId)?.result ?? null,
      )
    : { validated: false, notRun: "the trial's change is no longer kept" };
  if (again.judge.limitedBy !== undefined || ctx.quit?.aborted === true)
    return false;
  Object.assign(record, again);
  keepRecord(record, runDir);
  return true;
}
