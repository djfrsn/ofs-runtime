/** The file `--criteria` names, of `ofs run` and `ofs answer`: read and checked in one place. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCriteria, type ParsedCriteria } from "../exec/criteria.js";
import { LookupError } from "../runtime/records.js";

/** The text of the file `--criteria` names, relative to `cwd`; throws when it cannot be read. */
export function readCriteriaText(cwd: string, path: string): string {
  try {
    return readFileSync(resolve(cwd, path), "utf8");
  } catch {
    throw new LookupError(
      `--criteria ${path}: no such file, or it cannot be read`,
    );
  }
}

/** The criteria of that file, or the problem that stops the command. */
export function readCriteria(cwd: string, path: string): ParsedCriteria {
  const parsed = parseCriteria(readCriteriaText(cwd, path));
  return parsed.criteria === undefined
    ? { problem: `${path} ${parsed.problem}` }
    : parsed;
}
