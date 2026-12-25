/**
 * The deliberate faults of a change: the change without what it did to one of its files, one file
 * at a time. The mutation check of a proof (`collect.ts`) and the check of a benchmark task's exam
 * (`src/measure/task-check.ts`) make the same ones.
 */
import { changedFiles, type ChangedFile } from "./checkout.js";

/** At most this many changed files are taken back. */
const FAULT_LIMIT = 20;

export interface Faults {
  /** The files to take back, one for each fault. */
  files: ChangedFile[];
  /** Files over the limit. */
  leftOut: number;
}

/** The faults of the change from `base` to `head`; `isTest` names what tests it and is no part of it. */
export async function faultsOf(
  dir: string,
  { base, head }: { base: string; head: string },
  isTest: (path: string) => boolean,
): Promise<Faults> {
  const changed = (await changedFiles(dir, base, head))
    .filter(({ path }) => !isTest(path))
    .toSorted((a, b) => a.path.localeCompare(b.path));
  const files = changed.slice(0, FAULT_LIMIT);
  return { files, leftOut: changed.length - files.length };
}
