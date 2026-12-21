/**
 * File access for factory trees. Nothing here follows a symlink below the factory root,
 * and no absolute path ever reaches a diagnostic.
 */
import {
  accessSync,
  constants,
  type Dirent,
  type Stats,
  lstatSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Diagnostic } from "../model/types.js";
import { diag } from "./codes.js";

export type EntryKind =
  | "file"
  | "dir"
  | "symlink"
  | "other"
  | "missing"
  | "unreadable";

export interface Entry {
  name: string;
  kind: EntryKind;
}

function abs(root: string, rel: string): string {
  return rel === "" ? root : join(root, ...rel.split("/"));
}

function errorCode(err: unknown): string {
  return typeof err === "object" && err !== null && "code" in err
    ? String(err.code)
    : "unknown error";
}

function fileKind(entry: Dirent | Stats): EntryKind {
  if (entry.isSymbolicLink()) return "symlink";
  if (entry.isFile()) return "file";
  if (entry.isDirectory()) return "dir";
  return "other";
}

/** Kind of one path below the root, without following a symlink at that path. */
export function entryKind(root: string, rel: string): EntryKind {
  try {
    const st = lstatSync(abs(root, rel), { throwIfNoEntry: false });
    if (!st) return "missing";
    return fileKind(st);
  } catch (err) {
    const code = errorCode(err);
    return code === "ENOENT" || code === "ENOTDIR" ? "missing" : "unreadable";
  }
}

/** Where a walk down a relative path stopped, and the kind of entry found there. */
interface PathWalk {
  kind: EntryKind;
  /** The path walked so far, relative to the root. */
  at: string;
}

/**
 * Checks every component of `rel` (relative to `root`, `/` separators) and returns the
 * first that is a symlink, or the kind of the final component.
 */
export function walkPath(root: string, rel: string): PathWalk {
  const parts = rel.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const at = parts.slice(0, i).join("/");
    const kind = entryKind(root, at);
    if (kind === "symlink" || kind === "missing" || kind === "unreadable")
      return { kind, at };
    if (i < parts.length && kind !== "dir") return { kind: "missing", at };
    if (i === parts.length) return { kind, at };
  }
  return { kind: "missing", at: rel };
}

/** Directory entries sorted by name, without dot-entries. Returns `undefined` if unreadable. */
export function listEntries(
  root: string,
  rel: string,
  diagnostics: Diagnostic[],
): Entry[] | undefined {
  const path = abs(root, rel);
  try {
    // POSIX allows listing names without permission to look them up. Preserve
    // per-child errors in that case, even if the directory supplies file types.
    if (process.platform !== "win32") accessSync(path, constants.X_OK);
    return readdirSync(path, { withFileTypes: true })
      .filter(({ name }) => !name.startsWith("."))
      .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map((entry) => ({ name: entry.name, kind: fileKind(entry) }));
  } catch {
    // On filesystems without directory entry types, Node may stat entries while reading
    // them. Fall back to looking up each name so one inaccessible entry does not hide others.
  }
  let names: string[];
  try {
    names = readdirSync(path);
  } catch (err) {
    diagnostics.push(
      diag("file/read-error", `cannot read directory (${errorCode(err)})`, {
        file: rel || ".",
      }),
    );
    return undefined;
  }
  return names
    .filter((name) => !name.startsWith("."))
    .toSorted()
    .map((name) => ({
      name,
      kind: entryKind(root, rel === "" ? name : `${rel}/${name}`),
    }));
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** Normalises CRLF and CR line endings to LF. */
export function normaliseNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * Reads a regular file as UTF-8 text with line endings normalised to LF and a leading
 * byte-order mark removed. Reports a diagnostic and returns `undefined` on any problem.
 */
export function readText(
  root: string,
  rel: string,
  diagnostics: Diagnostic[],
): string | undefined {
  const { kind, at } = walkPath(root, rel);
  if (kind === "symlink") {
    diagnostics.push(
      diag(
        "file/symlink",
        at === rel
          ? "is a symlink; symlinks are not followed"
          : `path component "${at}" is a symlink; symlinks are not followed`,
        { file: rel },
      ),
    );
    return undefined;
  }
  if (kind !== "file") {
    if (kind === "unreadable")
      diagnostics.push(
        diag("file/read-error", "cannot read file", { file: rel }),
      );
    else
      diagnostics.push(
        diag(
          "file/not-a-file",
          kind === "missing" ? "does not exist" : "is not a regular file",
          { file: rel },
        ),
      );
    return undefined;
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(abs(root, rel));
  } catch (err) {
    diagnostics.push(
      diag("file/read-error", `cannot read file (${errorCode(err)})`, {
        file: rel,
      }),
    );
    return undefined;
  }
  let text: string;
  try {
    text = utf8.decode(bytes);
  } catch {
    diagnostics.push(
      diag("file/encoding", "is not valid UTF-8", { file: rel }),
    );
    return undefined;
  }
  if (text.startsWith("﻿")) text = text.slice(1);
  return normaliseNewlines(text);
}
