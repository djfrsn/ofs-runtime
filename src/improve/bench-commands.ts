/**
 * How a proposal is compared with the factory it was made for on the factory's benchmark suites:
 * the command a person runs, and the two files each suite's results are written to, beside the
 * proposal's record. Nothing here reads or runs anything; `ofs improve compare` does the work.
 */
import { join } from "node:path";
import type { ProposalRecord } from "./records.js";

/** The command that compares the current factory with the proposed one, on every suite. */
export function benchCommands(
  id: string,
  suites: readonly string[],
): ProposalRecord["bench"] {
  if (suites.length === 0) {
    return {
      suites: [],
      commands: [],
      note: "the factory has no benchmark suite (benchmarks/<suite>/suite.yaml), so there is nothing to compare the two on; read the diff, or add a suite to the factory first",
    };
  }
  return { suites: [...suites], commands: [`ofs improve compare ${id}`] };
}

/** The two reports of one suite, in the folder of the proposal's record. */
export function compareFiles(folder: string, suite: string) {
  return {
    current: join(folder, `bench-current-${suite}.md`),
    proposed: join(folder, `bench-proposed-${suite}.md`),
  };
}
