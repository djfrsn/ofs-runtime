/** The refusal of a factory that cannot run, and of one whose folder cannot be kept for its commands. */
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";

/** The factory cannot run: invalid files, unsupported capabilities, a bad policy or config. */
export class FactoryNotRunnableError extends Error {
  readonly factory: RegisteredFactory;
  /** What was found: the errors that stop the factory, and the warnings found along the way. */
  readonly diagnostics: Diagnostic[];

  constructor(
    factory: RegisteredFactory,
    diagnostics: Diagnostic[],
    message?: string,
  ) {
    super(message ?? `factory ${factory.name} (${factory.id}) cannot run`);
    this.factory = factory;
    this.diagnostics = diagnostics;
  }
}

/** Adds the folder's files, read from `root`, to a factory whose commands name it (`folderOf`). */
export async function withFolder(
  entry: RegisteredFactory,
  validated: EffectiveFactory,
  root: string,
): Promise<void> {
  // Read here: every command loads this file, and only a build needs the walk.
  const { folderOf, FolderTooLargeError } = await import(
    "../exec/factory-folder.js"
  );
  try {
    const folder = folderOf(validated, entry.path, root);
    if (folder !== undefined) validated.folder = folder;
  } catch (error) {
    if (!(error instanceof FolderTooLargeError)) throw error;
    throw new FactoryNotRunnableError(
      entry,
      [],
      `factory ${entry.name} (${entry.id}) cannot run: ${error.message}`,
    );
  }
}
