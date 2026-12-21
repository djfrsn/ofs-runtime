/**
 * The task a command's argument names, as a **task id** (decision D-key-2).
 *
 * A task id is returned unchanged, so a command that is given one costs nothing extra. A **ticket
 * key** is looked up in the factory the current directory identifies, when it identifies one: a
 * key is the name a person gave a slice of *that* factory's plan, and two factories may use the
 * same key, so a command run in one factory must never reach into another. Outside any factory
 * and any mapped checkout, the key is looked up across every registered factory, and a key
 * several tasks carry is refused with all of them listed.
 */
import { TASK_ID_PATTERN } from "../exec/ids.js";
import { RegistryError, selectFactory } from "../registry/registry.js";
import type { RegisteredFactory } from "../registry/config.js";
import {
  locateTask,
  noTaskNamed,
  storeOf,
  taskNamed,
  type StoreSource,
} from "../runtime/records.js";

/** Where the command runs: what picks the factory when the argument is a ticket key. */
export interface TaskRefWhere {
  cwd?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
}

/**
 * The factory the current directory identifies, or undefined when it identifies none. A directory
 * that identifies **several** is not one of them: the error is passed on, so the command refuses
 * (exit 2) and asks for `--factory` instead of looking the key up somewhere else.
 */
async function factoryHere(
  where: TaskRefWhere,
): Promise<RegisteredFactory | undefined> {
  try {
    const options: Parameters<typeof selectFactory>[0] = {};
    if (where.cwd !== undefined) options.cwd = where.cwd;
    if (where.env !== undefined) options.env = where.env;
    return await selectFactory(options);
  } catch (error) {
    // Neither inside a registered factory nor in a checkout one drives: no factory is chosen.
    if (error instanceof RegistryError && !error.ambiguous) return undefined;
    throw error;
  }
}

/**
 * The task id `named` stands for. Throws a `LookupError` (a usage error, exit 2) when it names no
 * task, or when several tasks of the factory carry it as a ticket key.
 */
export async function taskIdOf(
  source: StoreSource,
  named: string,
  where: TaskRefWhere,
): Promise<string> {
  if (TASK_ID_PATTERN.test(named)) return named;
  const entry = await factoryHere(where);
  if (entry === undefined) return locateTask(source, named).task.id;
  const label = `${entry.name} (${entry.id})`;
  const store = storeOf(source, entry);
  // A factory registered and never run holds no task, so it carries no key either.
  if (store === undefined) throw noTaskNamed(named, label);
  return taskNamed(store, named, label).id;
}
