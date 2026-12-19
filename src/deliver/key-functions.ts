/**
 * The key functions of a change: the handful of functions, types or files that carry it, named by
 * the delivering stage's agent and checked by the runtime against the delivered commit
 * (docs/delivery.md).
 *
 * A reader of a pull request follows these links first, so a wrong one costs more than none: the
 * path must be a file of that commit and the file must hold the name as a whole word. An entry
 * that does not check out fails the stage's attempt with a message that names it, so the agent
 * can correct it. The link is built from the checked path, the commit's full hash and the host of
 * the remote the runtime itself read — never from text the runtime did not check.
 */
import type { RunTool } from "./target.js";

/** One entry as the stage returned it. */
export interface KeyFunctionEntry {
  path: string;
  name: string;
  why: string;
}

/** One entry the runtime found in the delivered commit, with the line it is on. */
export interface CheckedKeyFunction extends KeyFunctionEntry {
  /** 1-based line of `path` at the delivered commit that holds `name`. */
  line: number;
}

/** What makes a link safe to build: a plain relative path of a git tree. */
const PLAIN_PATH = /^[A-Za-z0-9._][A-Za-z0-9._\-/]*$/;

/** A character that is part of a name, so a hit beside one is not the whole word. */
const WORD = /[A-Za-z0-9_$]/;

/**
 * Whether the path is one the runtime will look up and link to: a relative path of letters,
 * digits, `.`, `-`, `_` and `/`, with no `..` segment. Anything else is refused rather than
 * handed to git or put into a URL.
 */
export function plainPath(path: string): boolean {
  if (!PLAIN_PATH.test(path)) return false;
  return path.split("/").every((part) => part !== "" && part !== "..");
}

/** The 1-based line of `text` that holds `name` as a whole word, or undefined. */
export function wholeWordLine(text: string, name: string): number | undefined {
  const lines = text.split("\n");
  for (const [index, line] of lines.entries()) {
    for (
      let at = line.indexOf(name);
      at !== -1;
      at = line.indexOf(name, at + 1)
    )
      if (
        !WORD.test(line.slice(Math.max(0, at - 1), at)) &&
        !WORD.test(line.slice(at + name.length, at + name.length + 1))
      )
        return index + 1;
  }
  return undefined;
}

/**
 * The permalink of a file and a line at a commit: the host and `owner/name` of the remote the
 * runtime read from the checkout, and the commit's full hash, so the link keeps pointing at the
 * code the pull request holds. Undefined when the remote's URL is not a forge URL (a local path),
 * because the runtime never guesses a host.
 */
export function fileLink(
  repo: string | undefined,
  commit: string,
  path: string,
  line: number,
): string | undefined {
  if (repo === undefined || !plainPath(path)) return undefined;
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `https://${repo}/blob/${commit}/${encoded}#L${line}`;
}

/** Why one entry is not in the delivered commit, in the words the agent is asked again with. */
function problemOf(
  entry: KeyFunctionEntry,
  index: number,
  why: string,
): string {
  return `key function ${index + 1} (${JSON.stringify(entry.name)} in ${JSON.stringify(entry.path)}) ${why}`;
}

/** The content of a path at a commit, or undefined when the commit holds no such file. */
async function fileAt(
  git: string,
  dir: string,
  commit: string,
  path: string,
  run: RunTool,
): Promise<string | undefined> {
  const shown = await run(
    git,
    ["-C", dir, "cat-file", "blob", `${commit}:${path}`],
    dir,
  );
  return shown.code === 0 ? shown.stdout : undefined;
}

/** One entry checked against the delivered commit, or why it does not check out. */
async function checkEntry(input: {
  entry: KeyFunctionEntry;
  index: number;
  git: string;
  dir: string;
  commit: string;
  run: RunTool;
}): Promise<CheckedKeyFunction | { problem: string }> {
  const { entry, index, commit } = input;
  const short = commit.slice(0, 12);
  if (!plainPath(entry.path)) {
    return {
      problem: problemOf(
        entry,
        index,
        "has a path the runtime does not link to: a path of letters, digits, '.', '-', '_' and '/', relative to the repository root, with no '..'",
      ),
    };
  }
  const text = await fileAt(
    input.git,
    input.dir,
    commit,
    entry.path,
    input.run,
  );
  if (text === undefined) {
    return {
      problem: problemOf(
        entry,
        index,
        `names a path that is not a file of the delivered commit ${short}`,
      ),
    };
  }
  const line = wholeWordLine(text, entry.name);
  if (line === undefined) {
    return {
      problem: problemOf(
        entry,
        index,
        `names something that file does not hold as a whole word at the delivered commit ${short}`,
      ),
    };
  }
  return { ...entry, line };
}

/**
 * Every entry checked against the delivered commit, in the order the stage gave them, or the
 * problems of the entries that do not check out (all of them, so one re-ask can fix them all).
 */
export async function checkKeyFunctions(input: {
  entries: readonly KeyFunctionEntry[];
  git: string;
  dir: string;
  commit: string;
  run: RunTool;
}): Promise<CheckedKeyFunction[] | { problems: string[] }> {
  const checked: CheckedKeyFunction[] = [];
  const problems: string[] = [];
  for (const [index, entry] of input.entries.entries()) {
    const result = await checkEntry({
      entry,
      index,
      git: input.git,
      dir: input.dir,
      commit: input.commit,
      run: input.run,
    });
    if ("problem" in result) problems.push(result.problem);
    else checked.push(result);
  }
  return problems.length > 0 ? { problems } : checked;
}
