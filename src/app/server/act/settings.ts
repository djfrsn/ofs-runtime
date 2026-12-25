/**
 * Changes a setting of the machine for the page: how many tasks run at once
 * (`limits.parallelRuns`), and where a factory is read from, through the function
 * `ofs register --branch` and `--worktree` call. A person's acts alone, each recorded
 * (`setting-changes.ts`). A setting of the factory is in its repository and is not changed here.
 *
 * Both are read by what starts next: a waiting task reads the number again on each try, and a task
 * keeps the source it was created with, so nothing that runs changes.
 */
import type { Acts } from "../../act.js";
import {
  OPEN_CONFIG,
  type ParallelTasksBody,
  type SettingChanged,
  type SourceBody,
} from "../../act-settings.js";
import { ofsHome, withEnvFile } from "../../../exec/home.js";
import {
  MachineConfigError,
  readConfig,
  updateConfig,
} from "../../../registry/config.js";
import { RegistryError, registerFactory } from "../../../registry/registry.js";
import { ActRefused, shell } from "./refused.js";
import { PERSON_ONLY, problemsOf } from "./register.js";
import { recorded } from "./setting-changes.js";
import { sayTyped, type Typed } from "./typed-folder.js";

function refusalOf(error: unknown, command: string, at: Typed): ActRefused {
  if (error instanceof ActRefused) return error;
  if (error instanceof RegistryError)
    return new ActRefused(
      422,
      sayTyped(error.message, at),
      command,
      problemsOf(error, at),
    );
  if (error instanceof MachineConfigError)
    return new ActRefused(422, sayTyped(error.message, at), command);
  return new ActRefused(
    500,
    "the setting could not be changed; the page shows it as it is now",
    command,
  );
}

/** Changes how many tasks run at once on this machine. */
export async function setParallelTasks(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { parallelRuns }: ParallelTasksBody,
): Promise<SettingChanged> {
  if (acts.kind !== "person")
    throw new ActRefused(
      403,
      PERSON_ONLY("change how many tasks run at once", acts),
      OPEN_CONFIG,
    );
  try {
    const from = readConfig(env).limits.parallelRuns;
    if (from === parallelRuns) return { changed: false };
    await recorded(
      env,
      acts.name,
      { setting: "parallel-tasks", from, to: parallelRuns },
      () =>
        updateConfig(env, (config) => {
          config.limits.parallelRuns = parallelRuns;
        }),
    );
    return { changed: true };
  } catch (error) {
    const at = { typed: "", folder: "", home: ofsHome(env) };
    throw refusalOf(error, OPEN_CONFIG, at);
  }
}

const sourceWords = (branch: string | undefined) =>
  branch === undefined ? "checkout" : `branch ${branch}`;

/** Changes where the factory of `body` is read from, for the tasks that are started afterwards. */
export async function setSource(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: SourceBody,
): Promise<SettingChanged> {
  const branch = body.from === "branch" ? body.branch : undefined;
  // The folder is not said: a person puts it in the place of `<path>`.
  const command = `ofs register <path> ${branch === undefined ? "--worktree" : `--branch ${shell([branch])}`}`;
  if (acts.kind !== "person")
    throw new ActRefused(
      403,
      PERSON_ONLY("change where a factory is read from", acts),
      command,
    );
  const within = withEnvFile(env);
  let at: Typed = { typed: "", folder: "", home: ofsHome(within) };
  try {
    const { factories } = readConfig(within);
    const entry = factories.find(({ id }) => id === body.factory);
    if (entry === undefined)
      throw new ActRefused(404, "no such factory", command);
    at = { ...at, typed: "<path>", folder: entry.path };
    const from = entry.source?.branch;
    if (from === branch) return { changed: false };
    await recorded(
      within,
      acts.name,
      {
        setting: "factory-source",
        factory: entry.id,
        from: sourceWords(from),
        to: sourceWords(branch),
      },
      async () => {
        await registerFactory(entry.path, {
          env: within,
          source: branch === undefined ? "worktree" : { branch },
          // The page asked the person before it sent this.
          confirmSourceChange: () => {},
        });
      },
    );
    return { changed: true };
  } catch (error) {
    throw refusalOf(error, command, at);
  }
}
