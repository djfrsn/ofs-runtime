import type { BenchPlan } from "../exec/events/benchmark.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { SourceRead } from "../registry/factory-source.js";
import type { Runtime } from "./runtime.js";

/** The factory's files at the commit of a benchmark run's plan, whatever its branch names by now. */
export const planSource = (
  runtime: Runtime,
  entry: RegisteredFactory,
  { commit, branch = "HEAD" }: BenchPlan["factory"],
): Promise<SourceRead> =>
  runtime.source({ ...entry, source: { branch } }, undefined, {
    at: { commit },
  });

/** The files in the factory's own folder as they are now, whatever branch its tasks read it from. */
export function folderSource(
  runtime: Runtime,
  entry: RegisteredFactory,
): Promise<SourceRead> {
  const { source: _branch, ...own } = entry;
  return runtime.source(own, undefined, { withState: false });
}
