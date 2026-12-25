/**
 * Changes one setting in the text of `config.yaml` and leaves every other character of the file
 * as the person wrote it: their comments, their order, their quotes. Used where a change is to a
 * single setting (docs/config.md); a command that adds an entry writes the whole file again.
 *
 * The value's place comes from the YAML parser, and what was written is read back: a file whose
 * form this module cannot edit (an alias, say) gives `undefined`, and is never half changed.
 */
import { existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
  isMap,
  isScalar,
  parse,
  parseDocument,
  type Pair,
  type YAMLMap,
} from "yaml";
import { z } from "zod";
import { replaceFile } from "./config-file.js";

/** The two settings that are changed in place. */
export type SettingEdit =
  | { readonly set: "parallelRuns"; readonly to: number }
  | {
      readonly set: "source";
      /** The place of the factory in the list, and the branch it is read from; none: the checkout. */
      readonly factory: number;
      readonly branch: string | undefined;
    };

/** What `editOf` compares of a config. */
interface Settings {
  readonly limits: { readonly parallelRuns: number };
  readonly factories: ReadonlyArray<{
    readonly source?: { readonly branch: string } | undefined;
  }>;
}

/** The config with the two settings left out, to see whether anything else changed. */
const others = <C extends Settings>(config: C) => ({
  ...config,
  limits: { ...config.limits, parallelRuns: 0 },
  factories: config.factories.map((entry) => ({ ...entry, source: undefined })),
});

/** The one setting in which two configs differ; undefined when they differ in more than that. */
export function editOf<C extends Settings>(
  before: C,
  after: C,
): SettingEdit | undefined {
  if (!isDeepStrictEqual(others(before), others(after))) return undefined;
  const edits: SettingEdit[] = after.factories.flatMap((entry, factory) =>
    entry.source?.branch === before.factories[factory]?.source?.branch
      ? []
      : [{ set: "source", factory, branch: entry.source?.branch }],
  );
  const to = after.limits.parallelRuns;
  if (to !== before.limits.parallelRuns)
    edits.push({ set: "parallelRuns", to });
  return edits.length === 1 ? edits[0] : undefined;
}

/** Text put in place of the characters from `from` up to `to`. */
interface Splice {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

const eolOf = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");

const lineStart = (text: string, at: number) =>
  text.lastIndexOf("\n", at - 1) + 1;

/** Where the line of `at` ends, before its line break. */
function lineEnd(text: string, at: number): number {
  const end = text.indexOf("\n", at);
  if (end === -1) return text.length;
  return text[end - 1] === "\r" && end > at ? end - 1 : end;
}

const startOf = (node: unknown) =>
  isScalar(node) ? node.range?.[0] : undefined;

/** Where a value ends, without the comment and the line break after it. */
function endOf(node: unknown): number | undefined {
  if (isMap(node) && node.flow !== true) return endOf(node.items.at(-1)?.value);
  return isScalar(node) || isMap(node) ? node.range?.[1] : undefined;
}

const pairOf = (map: YAMLMap, key: string): Pair | undefined =>
  map.items.find((pair) => isScalar(pair.key) && pair.key.value === key);

/** Blanks up to the column of `at`: what a further key of the same block begins with. */
const indentOf = (text: string, at: number) =>
  " ".repeat(at - lineStart(text, at));

/** A branch as YAML reads it back as text. */
const branchText = (branch: string) =>
  /^[A-Za-z][\w./-]*$/.test(branch) && parse(branch) === branch
    ? branch
    : JSON.stringify(branch);

/** `entry` put first in a map that is written in braces. */
function firstInBraces(map: YAMLMap, entry: string): Splice | undefined {
  const at = map.range?.[0];
  if (at === undefined) return undefined;
  return {
    from: at + 1,
    to: at + 1,
    text: ` ${entry}${map.items.length === 0 ? " " : ","}`,
  };
}

function parallelRunsSplice(
  text: string,
  root: unknown,
  count: number,
): Splice | undefined {
  const entry = `parallelRuns: ${count}`;
  const eol = eolOf(text);
  const limits = isMap(root) ? root.get("limits", true) : undefined;
  if (limits === undefined) {
    if (isMap(root) && root.flow === true)
      return firstInBraces(root, `limits: { ${entry} }`);
    const gap = text === "" || text.endsWith("\n") ? "" : eol;
    const added = `${gap}limits:${eol}  ${entry}${eol}`;
    return { from: text.length, to: text.length, text: added };
  }
  if (!isMap(limits)) return undefined;
  const now = pairOf(limits, "parallelRuns");
  if (now !== undefined) {
    const [from, to] = [startOf(now.value), endOf(now.value)];
    if (from === undefined || to === undefined) return undefined;
    return { from, to, text: String(count) };
  }
  if (limits.flow === true) return firstInBraces(limits, entry);
  const first = startOf(limits.items[0]?.key);
  if (first === undefined) return undefined;
  return {
    from: first,
    to: first,
    text: `${entry}${eol}${indentOf(text, first)}`,
  };
}

/** `source: { branch }` put after the factory's path. */
function addSource(
  text: string,
  entry: YAMLMap,
  branch: string,
): Splice | undefined {
  const path = pairOf(entry, "path");
  const [key, end] = [startOf(path?.key), endOf(path?.value)];
  if (key === undefined || end === undefined) return undefined;
  const written = `branch: ${branchText(branch)}`;
  if (entry.flow === true)
    return { from: end, to: end, text: `, source: { ${written} }` };
  const eol = eolOf(text);
  const at = lineEnd(text, end);
  const indent = `${eol}${indentOf(text, key)}`;
  return {
    from: at,
    to: at,
    text: `${indent}source:${indent}  ${written}`,
  };
}

/** The lines of `source` taken out; a comment on a line of its own among them stays. */
function removeSource(
  text: string,
  entry: YAMLMap,
  pair: Pair,
): Splice | undefined {
  const [from, to] = [startOf(pair.key), endOf(pair.value)];
  if (from === undefined || to === undefined) return undefined;
  const place = entry.items.indexOf(pair);
  if (entry.flow === true) {
    const before = endOf(entry.items[place - 1]?.value);
    if (before !== undefined) return { from: before, to, text: "" };
    const next = startOf(entry.items[place + 1]?.key);
    return next === undefined ? undefined : { from, to: next, text: "" };
  }
  const end = lineEnd(text, to);
  const comments = text
    .slice(from, end)
    .split(/(?<=\n)/)
    .filter((line) => /^\s*#/.test(line))
    .join("");
  // The entry's first key is on the line of its `-`, which stays.
  if (place === 0) {
    const kept = comments === "" ? "" : `${eolOf(text)}${comments.trimEnd()}`;
    return { from, to: end, text: kept };
  }
  const broken = text.indexOf("\n", end);
  return {
    from: lineStart(text, from),
    to: broken === -1 ? text.length : broken + 1,
    text: comments,
  };
}

function sourceSplice(
  text: string,
  entry: unknown,
  branch: string | undefined,
): Splice | undefined {
  if (!isMap(entry)) return undefined;
  const pair = pairOf(entry, "source");
  if (pair === undefined)
    return branch === undefined ? undefined : addSource(text, entry, branch);
  if (branch === undefined) return removeSource(text, entry, pair);
  const now = isMap(pair.value) ? pairOf(pair.value, "branch") : undefined;
  const [from, to] = [startOf(now?.value), endOf(now?.value)];
  if (from === undefined || to === undefined) return undefined;
  return { from, to, text: branchText(branch) };
}

const Written = z.looseObject({
  limits: z.looseObject({}).optional(),
  factories: z.array(z.looseObject({})).optional(),
});

/** What a text says, in which nothing is shared: an alias is a value of its own. */
const read = (text: string) =>
  Written.parse(JSON.parse(JSON.stringify(parse(text) ?? {})));

/** What the file says after the edit: what the edited text must read back as. */
function expected(text: string, edit: SettingEdit): z.infer<typeof Written> {
  const config = read(text);
  if (edit.set === "parallelRuns")
    return { ...config, limits: { ...config.limits, parallelRuns: edit.to } };
  const entry = config.factories?.[edit.factory];
  if (edit.branch === undefined) delete entry?.["source"];
  else if (entry) entry["source"] = { branch: edit.branch };
  return config;
}

/** `text` with the one setting changed; undefined when the file's form does not let it be. */
export function editedText(
  text: string,
  edit: SettingEdit,
): string | undefined {
  try {
    const doc = parseDocument(text);
    if (doc.errors.length > 0) return undefined;
    const splice =
      edit.set === "parallelRuns"
        ? parallelRunsSplice(text, doc.contents, edit.to)
        : sourceSplice(
            text,
            doc.getIn(["factories", edit.factory], true),
            edit.branch,
          );
    if (splice === undefined) return undefined;
    const written =
      text.slice(0, splice.from) + splice.text + text.slice(splice.to);
    return isDeepStrictEqual(read(written), expected(text, edit))
      ? written
      : undefined;
  } catch {
    // An alias to nothing, a key where a map is expected: the file is left as it is.
    return undefined;
  }
}

/** Makes the edit in the file, which `check` must accept (it throws); false when it cannot be made. */
export function editFile(
  file: string,
  edit: SettingEdit,
  check: (config: unknown) => void,
): boolean {
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const edited = editedText(text, edit);
  if (edited === undefined) return false;
  check(parse(edited));
  replaceFile(file, edited);
  return true;
}
