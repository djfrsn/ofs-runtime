/**
 * Says of a released version what is done and what is wrong, for the page: the body of
 * `POST /api/act/version` goes through the function `ofs done` calls, so both leave the same events
 * but for where they came from. Nothing here runs a task it opened again: a runner takes it on.
 */
import type { Acts } from "../../act.js";
import type { VersionActed, VersionBody } from "../../act-version.js";
import { InterventionError } from "../../../exec/interventions.js";
import { RegistryError } from "../../../registry/registry.js";
import { DelegateError } from "../../../runtime/delegate.js";
import { answerVersionAsDelegate } from "../../../runtime/delegate-commands.js";
import { answerVersion, HumanOnlyError } from "../../../runtime/human.js";
import { LookupError } from "../../../runtime/records.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../../runtime/runtime.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** The same from a terminal, given `--as` a delegate where one is named. */
const commandOf = (
  { factory, version, wrong }: VersionBody,
  delegate?: string,
): string =>
  shell([
    "ofs",
    "done",
    version,
    "--factory",
    factory,
    ...(delegate === undefined ? [] : ["--as", delegate]),
    ...wrong.flatMap(({ task, note }) => ["--wrong", `${task}=${note}`]),
  ]);

function refusalOf(error: unknown, command: string, home: string): ActRefused {
  const said = error instanceof Error ? pathless(error.message, home) : "";
  if (error instanceof HumanOnlyError || error instanceof DelegateError)
    return new ActRefused(403, said, command);
  if (error instanceof LookupError) return new ActRefused(404, said, command);
  // The first line alone: the lines after it list every factory with its folder.
  if (error instanceof RegistryError)
    return new ActRefused(404, said.split("\n", 1)[0] ?? "", command);
  if (error instanceof InterventionError)
    return new ActRefused(409, said, command);
  if (error instanceof FactoryNotRunnableError)
    return new ActRefused(422, said, command);
  return new ActRefused(
    500,
    "the answer could not be recorded; the command says why in a terminal",
    command,
  );
}

/** Records the answer of `body` as `acts`, on the machine whose environment is `env`. */
export async function versionFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: VersionBody,
): Promise<VersionActed> {
  if (acts.kind === "none")
    throw new ActRefused(403, acts.reason, commandOf(body));
  const { factory, ...answer } = body;
  const from = { channel: "control-room", interactive: false, factory };
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const { done, reopened } = await (acts.kind === "person"
      ? answerVersion(runtime, answer, { ...from, name: acts.name })
      : answerVersionAsDelegate(runtime, answer, {
          ...from,
          via: "control-room",
          delegate: acts.name,
        }));
    return {
      done: done.length,
      reopened: reopened.length,
      runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
    };
  } catch (error) {
    // A command no rule gives the delegate is refused with `--as` too: what is left is a person's.
    const personal = acts.kind === "person" || error instanceof DelegateError;
    const command = commandOf(body, personal ? undefined : acts.name);
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}
