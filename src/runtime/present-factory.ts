/**
 * Whether an unfinished task runs on older files than the factory has now, and whether it can go on
 * at all: what `ofs show` and the task's page say beside the factory's digest. It reads and writes
 * nothing of the task.
 */
import { FactoryCopyError, taskFactory } from "../exec/factory-copy.js";
import { factoryDigest } from "../exec/factory-digest.js";
import { TERMINAL_STATUSES } from "../exec/store.js";
import type { EffectiveFactory } from "../model/types.js";
import {
  componentSourceOptions,
  type RegisteredFactory,
} from "../registry/config.js";
import type { BuildOptions } from "../resolve/effective.js";
import { locateTask, type StoreSource } from "./records.js";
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
    const config = source.config();
    const options = {
      defaultHarnessType: config.defaultHarness,
      ...componentSourceOptions(config, source.env),
      offline: true,
    };
    if (expected !== undefined && (await haveDigest(entry, expected, options)))
      return expected;
    const { validateFactory } = await import("../load/index.js");
    const { effective } = await validateFactory(entry.path, options);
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
