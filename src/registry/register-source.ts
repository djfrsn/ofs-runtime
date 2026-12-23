/**
 * The source `ofs register` records for a factory (docs/config.md, 414): `--branch <name>`
 * sets it, `--worktree` sets it back to the working tree, and neither keeps what the entry has.
 */
import { join, relative, resolve } from "node:path";
import type { RegisteredFactory } from "./config.js";
import { branchSourceProblem } from "../exec/home.js";
import { nearestFolder, realPath } from "./git.js";
import {
  FactorySourceError,
  readSource,
  type SourceRead,
} from "./factory-source.js";

/** What `ofs register` was asked about the source: a branch, the working tree, or nothing. */
export type SourceChoice = { branch: string } | "worktree" | undefined;

/** The source to record and the files to validate, or an error message. */
export type RegisteredSource =
  | { source: RegisteredFactory["source"]; read: SourceRead }
  | { refused: string };

/**
 * The path `ofs register` records for `path`: its real path, or, when the checkout does not hold
 * the folder (a factory read from a branch, 417), the real path of the nearest folder above
 * it with the rest of the path. Undefined when no folder above it is there either.
 */
function registeredRoot(path: string): string | undefined {
  const asked = resolve(path);
  const folder = nearestFolder(asked);
  return folder === undefined
    ? undefined
    : join(realPath(folder), relative(folder, asked));
}

/**
 * The folder `ofs register` records, the entry it has already, and its source after the command;
 * refused when the folder is not there and the factory is read from the working tree (one read
 * from a branch needs no folder in the checkout, 417).
 */
export function registeredFolder(
  path: string,
  factories: readonly RegisteredFactory[],
  choice: SourceChoice,
):
  | {
      root: string;
      existing: RegisteredFactory | undefined;
      source: RegisteredFactory["source"];
    }
  | { refused: string } {
  const root = registeredRoot(path);
  if (root === undefined) return { refused: `${path} is not a directory` };
  const existing = factories.find((f) => f.path === root);
  const source = sourceAfter(existing, choice);
  const asked = resolve(path);
  if (source === undefined && nearestFolder(asked) !== asked)
    return { refused: `${path} is not a directory` };
  return { root, existing, source };
}

/** The source the entry has after `ofs register`: the one asked for, else the one it has. */
function sourceAfter(
  existing: RegisteredFactory | undefined,
  choice: SourceChoice,
): RegisteredFactory["source"] {
  if (choice === undefined) return existing?.source;
  return choice === "worktree" ? undefined : { branch: choice.branch };
}

/**
 * Whether `ofs register` changes where a factory registered already is read from: only a person
 * does that (414), as only a person accepts a changed factory, since every new task then runs
 * other files.
 */
export function changesSource(
  existing: RegisteredFactory | undefined,
  choice: SourceChoice,
): boolean {
  if (existing === undefined || choice === undefined) return false;
  return sourceAfter(existing, choice)?.branch !== existing.source?.branch;
}

/**
 * Why the entry about to be replaced is not the one `ofs register` read before it validated the
 * factory (and, for a change of the source, before a person allowed it): another command
 * registered or unregistered the folder meanwhile. Writing over it would undo that command
 * without the checks this one made against it.
 */
export function replacedProblem(
  now: RegisteredFactory | undefined,
  read: RegisteredFactory | undefined,
): string | undefined {
  const same =
    now === undefined || read === undefined
      ? now === read
      : now.id === read.id &&
        now.name === read.name &&
        now.source?.branch === read.source?.branch;
  return same
    ? undefined
    : `the registry entry of ${(now ?? read)?.path ?? "the factory"} changed while it was registered; run ofs register again`;
}

/** The source of the entry after `ofs register`, read once so the factory is validated from it. */
export async function registerSource(
  root: string,
  existing: RegisteredFactory | undefined,
  source: RegisteredFactory["source"],
  env: NodeJS.ProcessEnv,
): Promise<RegisteredSource> {
  if (source !== undefined) {
    const problem = branchSourceProblem(source.branch);
    if (problem !== undefined)
      return {
        refused: `--branch ${JSON.stringify(source.branch)}: ${problem}`,
      };
  }
  try {
    const read = await readSource(
      { name: existing?.name ?? root, path: root, source },
      env,
      { withState: false },
    );
    return { source, read };
  } catch (error) {
    if (error instanceof FactorySourceError) return { refused: error.message };
    throw error;
  }
}

/**
 * Why registering again is refused: the factory it reads is named differently from the one
 * registered, and either the source changes or the factory is read from a branch. A new name is
 * a new factory id, and the tasks of the old one would no longer be found through the registry
 * (417); a branch moves without anyone registering it, so a commit that renames the factory
 * must not rename the entry silently. Undefined when the name is kept, and when a factory read
 * from the working tree is registered again as it is (a rename then works as it always has).
 */
export function renameProblem(
  existing: RegisteredFactory | undefined,
  choice: SourceChoice,
  name: string,
): string | undefined {
  if (existing === undefined || name === existing.name) return undefined;
  if (choice === undefined && existing.source === undefined) return undefined;
  const branch = choice === undefined ? existing.source?.branch : undefined;
  const to =
    choice === "worktree"
      ? "the working tree"
      : `branch ${branch ?? (choice === undefined ? "" : choice.branch)}`;
  const why =
    choice === undefined
      ? "a factory read from a branch keeps its tasks when the branch moves"
      : "a change of the source keeps the factory and its tasks";
  return `the factory read from ${to} is named ${name}, but ${existing.path} is registered as ${existing.name}; ${why}, so it cannot rename it. Change the source while the names agree, or unregister it first`;
}
