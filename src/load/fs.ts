/**
 * File access for factory trees. Nothing here follows a symlink below the factory root,
 * and no absolute path ever reaches a diagnostic.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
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

/** Kind of one path below the root, without following a symlink at that path. */
export function entryKind(root: string, rel: string): EntryKind {
  try {
    const st = lstatSync(abs(root, rel));
    if (st.isSymbolicLink()) return "symlink";
    if (st.isFile()) return "file";
    if (st.isDirectory()) return "dir";
    return "other";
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
  let names: string[];
  try {
    names = readdirSync(abs(root, rel));
  } catch (err) {
    diagnostics.push(
      diag("file/read-error", `cannot read directory (${errorCode(err)})`, {
        file: rel || ".",
      }),
    );
    return undefined;
  }
  return names
    .filter((n) => !n.startsWith("."))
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
