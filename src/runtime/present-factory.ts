/**
 * Whether an unfinished task runs on older files than the factory has now, and whether it can go on
 * at all: what `ofs show` and the task's page say beside the factory's digest. It reads and writes
 * nothing of the task.
 */
import { FactoryCopyError, taskFactory } from "../exec/factory-copy.js";
import {
  factoryDigest,
  factorySource,
  factoryState,
} from "../exec/factory-digest.js";
import { BlueprintIndex } from "../exec/graph.js";
import { TERMINAL_STATUSES } from "../exec/store.js";
import type { EffectiveFactory } from "../model/types.js";
import {
  componentSourceOptions,
  type RegisteredFactory,
} from "../registry/config.js";
import type { BuildOptions } from "../resolve/effective.js";
import { type Located, locateTask, type StoreSource } from "./records.js";
import type { TaskDetail } from "./task-detail.js";

type Source = StoreSource & { env: NodeJS.ProcessEnv };

/** The digest of an effective factory read from the entry's folder. */
async function digestOf(
  entry: RegisteredFactory,
  effective: EffectiveFactory,
): Promise<string> {
  const { folderOf } = await import("../exec/factory-folder.js");
  const folder = folderOf(effective, entry.path, entry.path);
  if (folder !== undefined) effective.folder = folder;
  return factoryDigest(effective);
}

/**
 * Whether the files in the registered folder have this digest. They are not validated: files with
 * the digest of a task are the ones it started with, which were valid then.
 */
async function haveDigest(
  entry: RegisteredFactory,
  digest: string,
  options: BuildOptions,
): Promise<boolean> {
  const { readFactoryTree } = await import("../load/loader.js");
  const { buildEffective } = await import("../resolve/effective.js");
  try {
    const { loaded } = readFactoryTree(entry.path);
    const effective = loaded && buildEffective(loaded, options).effective;
    return (
      effective !== undefined && (await digestOf(entry, effective)) === digest
    );
  } catch {
    // Files that are not valid can fail anywhere here; the validation after this says so.
    return false;
  }
}

function buildOptions(source: Source): BuildOptions {
  const config = source.config();
  return {
    defaultHarnessType: config.defaultHarness,
    ...componentSourceOptions(config, source.env),
    offline: true,
  };
}

/** The factory in the registered folder; undefined when it does not validate. */
async function presentFiles(
  entry: RegisteredFactory,
  options: BuildOptions,
): Promise<EffectiveFactory | undefined> {
  const { validateFactory } = await import("../load/index.js");
  return (await validateFactory(entry.path, options)).effective;
}

/**
 * Why a task cannot begin at `stage` again: the files in the registered folder have it no more,
 * though the copy the task runs under does. Undefined when they have it, while they cannot be read
 * or do not validate, and for a task of a factory read from a branch, which stays on its commit.
 */
export async function stageGone(
  source: Source,
  { entry, store, task }: Located & { task: { id: string } },
  stage: string,
): Promise<string | undefined> {
  if (factorySource(store, task.id)?.source === "branch") return undefined;
  const options = buildOptions(source);
  const { digest } = factoryState(store, task.id);
  // The files the task runs on have the stage, and looking whether they changed loads much less.
  if (
    digest !== undefined &&
    (await haveDigest(entry, digest, options).catch(() => false))
  )
    return undefined;
  const now = await presentFiles(entry, options).catch(() => undefined);
  if (now?.blueprint === undefined || BlueprintIndex.of(now).hasStage(stage))
    return undefined;
  return `the blueprint of factory ${entry.name} no longer has the stage ${stage}, so task ${task.id} cannot begin at it; name another with --from <stage>`;
}

/**
 * The digest of the files in the registered folder; undefined while they cannot be read or do not
 * validate. With `expected`, files that have that digest are not validated, which loads much less.
 */
export async function presentDigest(
  source: Source,
  entry: RegisteredFactory,
  expected?: string,
): Promise<string | undefined> {
  try {
    const options = buildOptions(source);
    if (expected !== undefined && (await haveDigest(entry, expected, options)))
      return expected;
    const effective = await presentFiles(entry, options);
    return effective && (await digestOf(entry, effective));
  } catch {
    return undefined;
  }
}

/**
 * The detail with `factoryNow`, the digest of the files in the folder when the task runs on others,
 * and `factoryProblem`, why the task cannot go on without a copy. A task of a factory read from a
 * branch stays on its commit, which its source names, so nothing is compared for it.
 */
export async function withPresentFactory(
  source: Source,
  detail: TaskDetail,
  present = presentDigest,
): Promise<TaskDetail> {
  if (TERMINAL_STATUSES.includes(detail.status)) return detail;
  const { entry, store } = locateTask(source, detail.id);
  const out = { ...detail };
  try {
    taskFactory(store, detail.id, entry.path);
  } catch (error) {
    if (!(error instanceof FactoryCopyError)) throw error;
    out.factoryProblem = error.message;
  }
  if (
    detail.factoryDigest === undefined ||
    detail.factorySource?.source === "branch"
  )
    return out;
  const now = await present(source, entry, detail.factoryDigest);
  if (now !== undefined && now !== detail.factoryDigest) out.factoryNow = now;
  return out;
}
