/**
 * Reading the files `ofs run --attach <file>` names. Every rule of docs/execution.md is checked
 * before the task is created, and a file that breaks one is a usage error that names the file
 * and the rule.
 */
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { documentsProblem, type DocumentCandidate } from "./attach.js";
import { fileName, MAX_DOCUMENT_BYTES } from "./types.js";

/** The documents of `--attach`, or the one problem that stops the command. */
export type Attachments =
  | { documents: DocumentCandidate[] }
  | { problem: string };

/** One file read, or the problem that stops the command. */
type OneFile =
  | { read: DocumentCandidate; problem?: undefined }
  | { problem: string; read?: undefined };

/** Reads one file as a document candidate named after the file. */
function readOne(cwd: string, path: string): OneFile {
  const file = resolve(cwd, path);
  try {
    const stat = statSync(file);
    if (!stat.isFile()) return { problem: `${path}: not a regular file` };
    if (stat.size > MAX_DOCUMENT_BYTES) {
      return {
        problem: `${path}: a document is at most ${MAX_DOCUMENT_BYTES} bytes, and this file is ${stat.size} bytes`,
      };
    }
  } catch {
    return { problem: `${path}: no such file` };
  }
  return {
    read: {
      name: fileName(path),
      content: readFileSync(file, "utf8"),
      source: path,
    },
  };
}

/**
 * Reads every `--attach` file, relative to `cwd`. The name of each document is the file's name;
 * `--attach` gives no title of its own (the title is read from the text).
 */
export function readAttachments(
  cwd: string,
  paths: readonly string[],
): Attachments {
  const documents: DocumentCandidate[] = [];
  for (const path of paths) {
    const one = readOne(cwd, path);
    if (one.read === undefined) return { problem: one.problem };
    documents.push(one.read);
  }
  const problem = documentsProblem(documents);
  return problem === undefined ? { documents } : { problem };
}
