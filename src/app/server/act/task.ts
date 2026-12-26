/**
 * A person's commands for a task, given from the page: `POST /api/act/task/<cancel | pause |
 * stop | resume | retry | reopen | resolve | confirm | refuse | accept | say | rename>` does what
 * `ofs cancel`, `ofs pause`, `ofs stop <task>`, `ofs resume` of a paused task, `ofs retry`, `ofs reopen`, `ofs resolve`
 * (with `--confirm` and `--refuse` for the two answers to a near match), `ofs accept`, `ofs say` and
 * `ofs rename` do, each through the function its command calls, so the log holds one kind of each. For a page
 * that acts as a delegate that is the function of the command with `--as`, which holds the delegate
 * to the machine config. The event says where it came from: channel `control-room`, no interactive
 * terminal. A rename is no person's command alone: it is given as whoever may start a task.
 *
 * Nothing here continues the task: a runner takes it on, and without one it waits for `ofs start`.
 * One thing does run here. Cancelling a task that no live runner holds runs the factory's
 * `x-ofs.finally` steps before it answers, as `ofs cancel` does (docs/cli.md): they are the
 * factory's own commands, run with the environment the machine config lets commands have.
 */
import type { Acted, Acts, TaskAct } from "../../act.js";
import { UnknownTaskError } from "../../../exec/errors.js";
import { InterventionError } from "../../../exec/interventions.js";
import type { Reopening } from "../../../exec/reopen-plan.js";
import { renameProblem, tooLongTitle } from "../../../exec/task-name.js";
import { DelegateError } from "../../../runtime/delegate.js";
import { acceptFactoryChangeAsDelegate } from "../../../runtime/delegate-accept.js";
import {
  answerNearMatchAsDelegate,
  cancelTaskAsDelegate,
  pauseTaskAsDelegate,
  reopenTaskAsDelegate,
  resolveTaskAsDelegate,
  resumeTaskAsDelegate,
  retryTaskAsDelegate,
  sendMessageAsDelegate,
} from "../../../runtime/delegate-commands.js";
import {
  acceptFactoryChange,
  cancelTask,
  HumanOnlyError,
  pauseTask,
  reopenTask,
  resumeTask,
  retryTask,
  sendMessage,
} from "../../../runtime/human.js";
import { LookupError } from "../../../runtime/records.js";
import { renameTask } from "../../../runtime/rename.js";
import { answerNearMatch, resolveTask } from "../../../runtime/resolve.js";
import {
  FactoryNotRunnableError,
  openRuntime,
  type Runtime,
} from "../../../runtime/runtime.js";
import type { Starter } from "../access.js";
import { ActRefused, pathless, shell } from "./refused.js";

type Say = Extract<TaskAct, { act: "say" }>;

/** What `ofs say` takes after the task. */
function wordsOfSay({ to, way, text }: Say): string[] {
  const words = to === undefined ? [] : ["--to", to];
  if (way === "after-turn") words.push("--after-turn");
  // Words that begin with a dash would be read as an option.
  if (text.startsWith("-")) words.push("--");
  return [...words, text];
}

type Reopen = Extract<TaskAct, { act: "reopen" }>;

/** What opens the task again: `reopen`, or words for an ended task from somebody told what follows. */
function reopeningOf(act: Reopen | Say): Reopening {
  if (act.act === "say")
    return {
      reason: act.text,
      ...(act.to !== undefined && { worker: act.to }),
    };
  const { reason, from, check } = act;
  const { name, url } = check ?? {};
  return {
    reason,
    ...(from !== undefined && { from }),
    ...(name !== undefined && {
      check: { name, ...(url !== undefined && { url }) },
    }),
  };
}

/** What `ofs reopen` takes after the task. */
function wordsOfReopen({ reason, from, worker, check }: Reopening): string[] {
  const words = ["--note", reason];
  if (from !== undefined) words.push("--from", from);
  if (worker !== undefined) words.push("--to", worker);
  if (check !== undefined) words.push("--check", check.name);
  if (check?.url !== undefined) words.push("--link", check.url);
  return words;
}

/** For an act that opens the task again: what does. */
const whyOpened = (act: TaskAct): Reopening | undefined =>
  act.act === "reopen" || (act.act === "say" && act.reopen === true)
    ? reopeningOf(act)
    : undefined;

/** What pauses a task and lets it go on again. */
type Holding = Extract<TaskAct, { act: "pause" | "stop" | "resume" }>;

const isHolding = (act: TaskAct): act is Holding =>
  act.act === "pause" || act.act === "stop" || act.act === "resume";

const wordsOfHolding = (act: Holding): string[] => [
  ...(act.note === undefined ? [] : ["--note", act.note]),
  ...(act.act === "stop" && act.cutCommand === true ? ["--cut-command"] : []),
];

/** The command that does the same from a terminal, given `--as` a delegate where one is named. */
function commandOf(act: TaskAct, delegate?: string): string {
  // Before what the command takes: after the `--` of a message nothing is read as an option.
  const as = delegate === undefined ? [] : ["--as", delegate];
  if (act.act === "confirm" || act.act === "refuse") {
    const answer = [`--${act.act}`, act.commit];
    return shell(["ofs", "resolve", act.task, ...as, ...answer]);
  }
  const why = whyOpened(act);
  if (why !== undefined)
    return shell(["ofs", "reopen", act.task, ...as, ...wordsOfReopen(why)]);
  const words = ["ofs", act.act, act.task, ...as];
  if (isHolding(act)) words.push(...wordsOfHolding(act));
  if (act.act === "cancel" && act.reason !== undefined)
    words.push("--note", act.reason);
  if (act.act === "retry" && act.note !== undefined)
    words.push("--note", act.note);
  if (act.act === "resolve") {
    if (act.commit !== undefined) words.push("--commit", act.commit);
    words.push("--note", act.note);
  }
  // A name that begins with a dash would be read as an option.
  if (act.act === "rename")
    words.push(...(act.name.startsWith("-") ? ["--"] : []), act.name);
  if (act.act === "say") words.push(...wordsOfSay(act));
  return shell(words);
}

/** An act that is a person's command, or a delegate's who was given it. */
type Command = Exclude<TaskAct, { act: "rename" }>;
type Rename = Extract<TaskAct, { act: "rename" }>;

type Summary = Awaited<ReturnType<typeof cancelTask>>;

/** What `say` sends, with the worker and the way only where the page named them. */
const messageOf = ({ to, text, way }: Say) => ({
  text,
  ...(to !== undefined && { to }),
  ...(way !== undefined && { way }),
});

/** What `ofs pause`, `ofs stop <task>` and `ofs resume` take, only where the page gave it. */
const holdingOf = (act: Holding) => ({
  ...(act.note !== undefined && { note: act.note }),
  ...(act.act === "stop" && act.cutCommand === true && { cutCommand: true }),
});

const FROM_THE_PAGE = { channel: "control-room", interactive: false } as const;

/** The command of `act`, given as the person `name`. */
async function asPerson(
  runtime: Runtime,
  act: Command,
  name: string,
): Promise<Summary> {
  const who = { ...FROM_THE_PAGE, name };
  if (isHolding(act))
    return act.act === "resume"
      ? resumeTask(runtime, act.task, { ...who, ...holdingOf(act) })
      : pauseTask(runtime, act.task, {
          ...who,
          ...holdingOf(act),
          how: act.act,
        }).task;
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
    case "reopen":
      return (await reopenTask(runtime, act.task, reopeningOf(act), who)).task;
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
      if (act.reopen === true)
        return (await reopenTask(runtime, act.task, reopeningOf(act), who))
          .task;
      const message = messageOf(act);
      return (await sendMessage(runtime, act.task, message, who)).task;
    }
  }
}

/** The command of `act`, given `--as` the delegate; refused where the machine config gives it none. */
async function asDelegate(
  runtime: Runtime,
  act: Command,
  delegate: string,
): Promise<Summary> {
  const who = { ...FROM_THE_PAGE, via: "control-room", delegate } as const;
  if (isHolding(act))
    return act.act === "resume"
      ? resumeTaskAsDelegate(runtime, act.task, { ...who, ...holdingOf(act) })
      : pauseTaskAsDelegate(runtime, act.task, {
          ...who,
          ...holdingOf(act),
          how: act.act,
        }).task;
  switch (act.act) {
    case "cancel":
      return cancelTaskAsDelegate(runtime, act.task, {
        ...who,
        ...(act.reason !== undefined && { reason: act.reason }),
      });
    case "retry":
      return retryTaskAsDelegate(runtime, act.task, {
        ...who,
        ...(act.note !== undefined && { note: act.note }),
      });
    case "reopen":
      return (
        await reopenTaskAsDelegate(runtime, act.task, reopeningOf(act), who)
      ).task;
    case "resolve":
      return resolveTaskAsDelegate(runtime, act.task, {
        ...who,
        note: act.note,
        ...(act.commit !== undefined && { commit: act.commit }),
      });
    case "confirm":
    case "refuse": {
      const isWork = act.act === "confirm";
      return answerNearMatchAsDelegate(runtime, act.task, {
        ...who,
        isWork,
        commit: act.commit,
      });
    }
    case "accept":
      return (await acceptFactoryChangeAsDelegate(runtime, act.task, who)).task;
    case "say": {
      if (act.reopen === true)
        return (
          await reopenTaskAsDelegate(runtime, act.task, reopeningOf(act), who)
        ).task;
      const message = messageOf(act);
      return (await sendMessageAsDelegate(runtime, act.task, message, who))
        .task;
    }
  }
}

/** The refusal the page is told, in the runtime's own sentence; anything else names no cause. */
function refusalOf(error: unknown, command: string, home: string): ActRefused {
  if (error instanceof ActRefused) return error;
  const said = error instanceof Error ? pathless(error.message, home) : "";
  if (error instanceof HumanOnlyError || error instanceof DelegateError)
    return new ActRefused(403, said, command);
  if (error instanceof LookupError || error instanceof UnknownTaskError)
    return new ActRefused(404, said, command);
  // The task is not in a state that takes the command: it ended, or it has not.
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

const acted = (runtime: Runtime, task: Summary): Acted => ({
  task: { id: task.id, factory: task.factory.id, status: task.status },
  runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
});

/** Gives the command of `act` as `acts`, on the machine whose environment is `env`. */
export async function actOnTask(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  act: Command,
): Promise<Acted> {
  if (acts.kind === "none")
    throw new ActRefused(403, acts.reason, commandOf(act));
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const task = await (acts.kind === "person"
      ? asPerson(runtime, act, acts.name)
      : asDelegate(runtime, act, acts.name));
    return acted(runtime, task);
  } catch (error) {
    // A command no rule gives the delegate is refused with `--as` too: what is left is a person's.
    const personal = acts.kind === "person" || error instanceof DelegateError;
    const command = commandOf(act, personal ? undefined : acts.name);
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}

/** Renames a task as `starter`, on the machine whose environment is `env`. */
export async function renameFor(
  env: NodeJS.ProcessEnv,
  starter: Starter | { reason: string },
  act: Rename,
): Promise<Acted> {
  const command = commandOf(act);
  if ("reason" in starter) throw new ActRefused(403, starter.reason, command);
  const problem = tooLongTitle(act.name) ?? renameProblem(act.name);
  // Said under the name on the page: without the `name:` a command line puts before it.
  if (problem !== undefined) throw new ActRefused(422, problem, command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const { task } = renameTask(runtime, act.task, act.name, {
      actor: { ...starter, via: "control-room" },
      interactive: false,
    });
    return acted(runtime, task);
  } catch (error) {
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}
