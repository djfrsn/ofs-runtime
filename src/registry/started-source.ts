/**
 * The source a factory's tasks were started from, read from its state store (D-reregister-1).
 * The registry entry is not the only record of where a factory is read from: unregistering keeps
 * the store, and registering the same name and path again finds it under the same id. So removing
 * an entry whose store holds tasks, and registering a path whose store's newest task was started
 * from another source, are a person's command, as changing the source of an entry is (414).
 */
import { existsSync } from "node:fs";
import { factoryPaths, type FactoryIdentity } from "../exec/home.js";
import { Store } from "../exec/store.js";
import type { RegisteredFactory } from "./config.js";

/**
 * What the store of `identity` says about its tasks: `none` when it has no store or no task, the
 * source of its newest task (a task created before the source was recorded read the working
 * tree, 415), or `unreadable` when the store cannot be opened (another schema version).
 */
function startedSource(
  identity: FactoryIdentity,
  env: NodeJS.ProcessEnv,
): "none" | "unreadable" | { source: RegisteredFactory["source"] } {
  const paths = factoryPaths(identity, env);
  if (!existsSync(paths.stateDb)) return "none";
  let store: Store;
  try {
    store = Store.openReadOnly(paths);
  } catch {
    return "unreadable";
  }
  try {
    const newest = store.listTasks().at(-1);
    if (newest === undefined) return "none";
    const [created] = store.eventsOf(newest.id, ["task.created"]);
    const record =
      created?.type === "task.created"
        ? created.payload.factorySource
        : undefined;
    const branch = record?.source === "branch" ? record.branch : undefined;
    return { source: branch === undefined ? undefined : { branch } };
  } finally {
    store.close();
  }
}

/**
 * Whether registering `identity` with `source` changes the source its store's tasks were started
 * from. A store that holds no task changes nothing; one that cannot be read is taken as a change.
 */
function changesStartedSource(
  identity: FactoryIdentity,
  source: RegisteredFactory["source"],
  env: NodeJS.ProcessEnv,
): boolean {
  const started = startedSource(identity, env);
  if (started === "none") return false;
  if (started === "unreadable") return true;
  return started.source?.branch !== source?.branch;
}

/**
 * Calls `confirm` (which throws to refuse) when registering `entry` changes the source its
 * store's tasks were started from. An entry `existing` of the same id says where they are read
 * from already, and changing it is checked against the entry (414); none, or one of another id
 * (a renamed factory), does not, and the store does.
 */
export async function confirmStartedSource(
  existing: RegisteredFactory | undefined,
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  confirm: ((factory: string) => void | Promise<void>) | undefined,
): Promise<void> {
  if (existing?.id === entry.id) return;
  const identity = { name: entry.name, root: entry.path };
  if (changesStartedSource(identity, entry.source, env))
    await confirm?.(entry.name);
}

/** Whether the store of `identity` holds a task (or cannot be read to say it does not). */
export function holdsTasks(
  identity: FactoryIdentity,
  env: NodeJS.ProcessEnv,
): boolean {
  return startedSource(identity, env) !== "none";
}
