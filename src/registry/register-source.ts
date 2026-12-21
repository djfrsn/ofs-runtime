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
      false,
    );
    return { source, read };
  } catch (error) {
    if (error instanceof FactorySourceError) return { refused: error.message };
    throw error;
  }
}
