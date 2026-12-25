/**
 * Reading the files `ofs run --attach <file>` names. What a document may be is checked with the
 * task's other fields (`src/runtime/new-task.ts`); here only what stops a file from being read.
 */
import { readFileSync, type Stats, statSync } from "node:fs";
import { resolve } from "node:path";
import { LookupError } from "../runtime/records.js";
import type { DocumentCandidate } from "./attach.js";
import { fileName, MAX_DOCUMENT_BYTES } from "./types.js";

const refused = (problem: string) => new LookupError(`--attach ${problem}`);

function statOf(file: string, path: string): Stats {
  try {
    return statSync(file);
  } catch {
    throw refused(`${path}: no such file`);
  }
}

/** Reads one file as a document candidate named after the file. */
function readOne(cwd: string, path: string): DocumentCandidate {
  const file = resolve(cwd, path);
  const stat = statOf(file, path);
  if (!stat.isFile()) throw refused(`${path}: not a regular file`);
  if (stat.size > MAX_DOCUMENT_BYTES)
    throw refused(
      `${path}: a document is at most ${MAX_DOCUMENT_BYTES} bytes, and this file is ${stat.size} bytes`,
    );
  return {
    name: fileName(path),
    content: readFileSync(file, "utf8"),
    source: path,
  };
}

/**
 * Reads every `--attach` file, relative to `cwd`; throws a usage error for one that cannot be
 * read. The name of each document is the file's name; `--attach` gives no title of its own (the
 * title is read from the text).
 */
export const readAttachments = (
  cwd: string,
  paths: readonly string[],
): DocumentCandidate[] => paths.map((path) => readOne(cwd, path));
