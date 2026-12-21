/**
 * The source `ofs register` records for a factory (docs/config.md, D-ref-1): `--branch <name>`
 * sets it, `--worktree` sets it back to the working tree, and neither keeps what the entry has.
 */
import { branchSourceProblem, type RegisteredFactory } from "./config.js";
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

/** The source of the entry after `ofs register`, read once so the factory is validated from it. */
export async function registerSource(
  root: string,
  existing: RegisteredFactory | undefined,
  choice: SourceChoice,
  env: NodeJS.ProcessEnv,
): Promise<RegisteredSource> {
  const source =
    choice === undefined
      ? existing?.source
      : choice === "worktree"
        ? undefined
        : { branch: choice.branch };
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
 * (D-ref-4); a branch moves without anyone registering it, so a commit that renames the factory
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
