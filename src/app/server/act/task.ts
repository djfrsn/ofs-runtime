/**
 * A person's commands for a task, given from the page: `POST /api/act/task/<cancel | retry |
 * resolve | confirm | refuse | accept | say>` does what `ofs cancel`, `ofs retry`, `ofs resolve`
 * (with `--confirm` and `--refuse` for the two answers to a near match), `ofs accept` and `ofs say`
 * do, each through the function its command calls, so the log holds one kind of each. The event
 * says where it came from: channel `control-room`, no interactive terminal.
 *
 * Nothing here continues the task: a runner takes it on, and without one it waits for `ofs start`.
 * One thing does run here. Cancelling a task that no live runner holds runs the factory's
 * `x-ofs.finally` steps before it answers, as `ofs cancel` does (docs/cli.md): they are the
 * factory's own commands, run with the environment the machine config lets commands have.
 */
import type { Acted, Acts, TaskAct } from "../../act.js";
import { UnknownTaskError } from "../../../exec/errors.js";
import { InterventionError } from "../../../exec/interventions.js";
import { DelegateError } from "../../../runtime/delegate.js";
import { acceptFactoryChangeAsDelegate } from "../../../runtime/delegate-accept.js";
import {
  acceptFactoryChange,
  cancelTask,
  HumanOnlyError,
  retryTask,
  sendMessage,
} from "../../../runtime/human.js";
import { LookupError } from "../../../runtime/records.js";
import { answerNearMatch, resolveTask } from "../../../runtime/resolve.js";
import {
  FactoryNotRunnableError,
  openRuntime,
  type Runtime,
} from "../../../runtime/runtime.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** The command that does the same from a terminal; a delegate's names it (`--as`). */
function commandOf(act: TaskAct, acts: Acts): string {
  if (act.act === "confirm" || act.act === "refuse")
    return shell(["ofs", "resolve", act.task, `--${act.act}`, act.commit]);
  const words = ["ofs", act.act, act.task];
  if (act.act === "cancel" && act.reason !== undefined)
    words.push("--reason", act.reason);
  if (act.act === "retry" && act.note !== undefined)
    words.push("--note", act.note);
  if (act.act === "resolve") {
    if (act.commit !== undefined) words.push("--commit", act.commit);
    words.push("--note", act.note);
  }
  if (act.act === "say") {
    if (act.to !== undefined) words.push("--to", act.to);
    // Words that begin with a dash would be read as an option.
    if (act.text.startsWith("-")) words.push("--");
    words.push(act.text);
  }
  if (act.act === "accept" && acts.kind === "delegate")
    words.push("--as", acts.name);
  return shell(words);
}

type Summary = Awaited<ReturnType<typeof cancelTask>>;

/** The command of `act`, given as the person `name`. */
async function asPerson(
  runtime: Runtime,
  act: TaskAct,
  name: string,
): Promise<Summary> {
  const who = { channel: "control-room", interactive: false, name };
  switch (act.act) {
    case "cancel":
      return cancelTask(runtime, act.task, {
        ...who,
        ...(act.reason !== undefined && { reason: act.reason }),
      });
    case "retry":
      return retryTask(runtime, act.task, {
        ...who,
        ...(act.note !== undefined && { note: act.note }),
      });
    case "resolve":
      return resolveTask(runtime, act.task, {
        ...who,
        note: act.note,
        ...(act.commit !== undefined && { commit: act.commit }),
      });
    case "confirm":
    case "refuse": {
      const isWork = act.act === "confirm";
      return answerNearMatch(runtime, act.task, {
        ...who,
        isWork,
        commit: act.commit,
      });
    }
    case "accept":
      return (await acceptFactoryChange(runtime, act.task, who)).task;
    case "say": {
      const { to, text } = act;
      const message = { text, ...(to !== undefined && { to }) };
      return (await sendMessage(runtime, act.task, message, who)).task;
    }
  }
}

/** What a command does to a task, where its own name does not say it. */
const WORDS: ReadonlyMap<TaskAct["act"], string> = new Map([
  ["say", "write to"],
  ["confirm", "resolve"],
  ["refuse", "resolve"],
]);

/** Why a delegate may not give a command that the page gives for a person alone. */
const personOnly = (act: TaskAct["act"], name: string) =>
  `only a person may ${WORDS.get(act) ?? act} a task from the page, and this control room acts as the delegate ${JSON.stringify(name)}: run the command in your own terminal, or with --as where \`delegates.<name>.commands\` in config.yaml gives it to the delegate`;

/** The refusal the page is told, in the runtime's own sentence; anything else names no cause. */
function refusalOf(error: unknown, command: string, home: string): ActRefused {
  if (error instanceof ActRefused) return error;
  const said = error instanceof Error ? pathless(error.message, home) : "";
  if (error instanceof HumanOnlyError || error instanceof DelegateError)
    return new ActRefused(403, said, command);
  if (error instanceof LookupError || error instanceof UnknownTaskError)
    return new ActRefused(404, said, command);
  // The task is not in a state that takes the command: it ended, or it did not fail.
  if (error instanceof InterventionError)
    return new ActRefused(409, said, command);
  if (error instanceof FactoryNotRunnableError)
    return new ActRefused(422, said, command);
  return new ActRefused(
    500,
    "the command could not be given; it says why in a terminal",
    command,
  );
}

/** Gives the command of `act` as `acts`, on the machine whose environment is `env`. */
export async function actOnTask(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  act: TaskAct,
): Promise<Acted> {
  const command = commandOf(act, acts);
  if (acts.kind === "none") throw new ActRefused(403, acts.reason, command);
  if (acts.kind === "delegate" && act.act !== "accept")
    throw new ActRefused(403, personOnly(act.act, acts.name), command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const task =
      acts.kind === "person"
        ? await asPerson(runtime, act, acts.name)
        : (
            await acceptFactoryChangeAsDelegate(runtime, act.task, {
              delegate: acts.name,
              channel: "control-room",
              via: "control-room",
              interactive: false,
            })
          ).task;
    return {
      task: { id: task.id, factory: task.factory.id, status: task.status },
      runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
    };
  } catch (error) {
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}
