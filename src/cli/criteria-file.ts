/** The file `--criteria` names, of `ofs run` and `ofs answer`: read and checked in one place. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCriteria, type ParsedCriteria } from "../exec/criteria.js";

/** The criteria of the file `--criteria` names, relative to `cwd`, or the problem that stops the command. */
export function readCriteria(cwd: string, path: string): ParsedCriteria {
  let text: string;
  try {
    text = readFileSync(resolve(cwd, path), "utf8");
  } catch {
    return { problem: `${path}: no such file, or it cannot be read` };
  }
  const parsed = parseCriteria(text);
  return parsed.criteria === undefined
    ? { problem: `${path} ${parsed.problem}` }
    : parsed;
}
