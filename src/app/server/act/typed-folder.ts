/**
 * A folder of this machine that a person typed into the page: how the server reads it, and how a
 * sentence of the runtime is said back. No answer names a folder of this machine but in the words
 * that were typed: the folder the runtime resolved is said as typed, the runtime's home by its
 * name, and at any other folder the sentence ends.
 */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { ActRefused } from "./refused.js";

const NOT_WHOLE =
  "write the folder's whole path, from / or from ~: the control room does not know which folder you are in";

/** The folder `typed` names; 422 for one that is not whole, since the server has no folder of the reader's. */
export function folderOf(typed: string, command: string): string {
  if (typed === "~") return homedir();
  if (/^~[\\/]/.test(typed)) return join(homedir(), typed.slice(2));
  if (!isAbsolute(typed)) throw new ActRefused(422, NOT_WHOLE, command);
  return resolve(typed);
}

function real(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

/** Where a path of this machine begins in a sentence: after a blank, a quote or a bracket. */
const A_FOLDER = /(?<=^|[\s"'`(=])(?:~?[\\/]|[A-Za-z]:[\\/])[^\s"'`,;)]/;

const ELSEWHERE = "another folder of this machine";

export interface Typed {
  /** What the person typed, and the folder it was read as. */
  readonly typed: string;
  readonly folder: string;
  /** The runtime's home. */
  readonly home: string;
  /** Further folders the runtime may name, each with the words to say in its place. */
  readonly known?: ReadonlyArray<readonly [folder: string, words: string]>;
}

/** A character of the private use area: it stands for nothing in any text. */
const MARK = "\uE000";
const HELD = new RegExp(`${MARK}(\\d+)${MARK}`, "g");

/** `sentence` as it may be answered: see the head of this file. */
export function sayTyped(sentence: string, at: Typed): string {
  const names: Array<readonly [string, string]> = [
    [at.folder, at.typed],
    [real(at.folder) ?? at.folder, at.typed],
    ...(at.known ?? []),
    [at.home, "$OFS_HOME"],
    [real(at.home) ?? at.home, "$OFS_HOME"],
  ];
  // Longest first, so that a folder inside another is not said as the outer one.
  const longest = names
    .filter(([folder]) => folder !== "")
    .toSorted(([a], [b]) => b.length - a.length);
  let held = sentence;
  // Each is held by its place in the list, between two marks no sentence of the runtime has.
  longest.forEach(([folder], place) => {
    held = held.replaceAll(folder, `${MARK}${place}${MARK}`);
  });
  const other = A_FOLDER.exec(held);
  if (other !== null) held = held.slice(0, other.index) + ELSEWHERE;
  return held.replace(
    HELD,
    (_, place: string) => longest[Number(place)]?.[1] ?? ELSEWHERE,
  );
}
