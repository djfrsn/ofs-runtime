import { selectFactory, type SelectOptions } from "../registry/registry.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { Runtime } from "./runtime.js";

/** The factory a command acts on (`factory`: name, id or path; else the runtime's current directory decides). */
export function chooseFactory(
  runtime: Runtime,
  factory?: string,
): Promise<RegisteredFactory> {
  const options: SelectOptions = { cwd: runtime.cwd, env: runtime.env };
  if (factory !== undefined) options.factory = factory;
  return selectFactory(options);
}
