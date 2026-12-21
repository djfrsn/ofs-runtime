import { selectFactory, type SelectOptions } from "../registry/registry.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import type { Runtime } from "./runtime.js";

/**
 * The factory a command acts on (`factory`: name, id or path; else the runtime's current directory
 * decides). `fetched` is for a command that creates a task: a branch source is fetched before its
 * declarations choose, and the commit they were read at is put there (D-ref-4).
 */
export function chooseFactory(
  runtime: Runtime,
  factory?: string,
  fetched?: Map<string, BranchCommit>,
): Promise<RegisteredFactory> {
  const options: SelectOptions = { cwd: runtime.cwd, env: runtime.env };
  if (factory !== undefined) options.factory = factory;
  if (fetched !== undefined) options.fetched = fetched;
  return selectFactory(options);
}
