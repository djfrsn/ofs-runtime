/**
 * The commands that compare a factory with a proposed one on its benchmark suites. They are made
 * from the places given: `ofs improve` gives whole paths, for the terminal it prints them in, and
 * the read server gives the factory's name and paths from the folder of the proposal's record, so
 * that its answer names no folder of its machine. Nothing here reads or runs anything.
 */
import { join } from "node:path";
import type { ProposalRecord } from "./records.js";

/** Quotes a word for a POSIX shell when needed. */
function shellQuote(s: string): string {
  return /^[A-Za-z0-9_./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/** The exact commands that compare the current factory with the proposed one on each suite. */
export function benchCommands(
  current: string,
  proposed: string,
  suites: readonly string[],
  outDir: string,
): ProposalRecord["bench"] {
  if (suites.length === 0) {
    return {
      suites: [],
      commands: [],
      note: "the factory has no benchmark suite (benchmarks/<suite>/suite.yaml), so there is nothing to compare the two on; read the diff, or add a suite to the factory first",
    };
  }
  const q = shellQuote;
  const commands: string[] = [];
  for (const s of suites)
    commands.push(
      `ofs bench ${q(s)} --factory ${q(current)} --out ${q(join(outDir, `bench-current-${s}.md`))}`,
    );
  commands.push(`ofs register ${q(proposed)}`);
  for (const s of suites)
    commands.push(
      `ofs bench ${q(s)} --factory ${q(proposed)} --out ${q(join(outDir, `bench-proposed-${s}.md`))}`,
    );
  commands.push(`ofs unregister ${q(proposed)}`);
  return { suites: [...suites], commands };
}
