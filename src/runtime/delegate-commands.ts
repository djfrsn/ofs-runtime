/**
 * Gives a person's command for a task as a delegate: `ofs retry | reopen | cancel | pause | stop |
 * resume | resolve | say <task> --as <delegate>` and `ofs done <version> --as <delegate>` (docs/cli.md), for an agent that acts for a person under a name the person
 * declared in the machine config, with the factories and the commands it is given
 * (`delegates.<name>.commands`, docs/config.md).
 *
 * Like a delegate's answer to a gate (`delegate.ts`) this is not the human channel: it may come
 * from a coding agent's shell and from a terminal nobody sits at. What is checked is that the
 * command does not run inside an agent session the runtime itself started, and that one rule of
 * this delegate names both the task's factory and the command. What the command then does is what
 * it does for a person (`task-commands.ts`, `reopen.ts`, `resolve.ts`); its event names the delegate, the
 * person it acted for and the rule.
 *
 * The rule itself is `delegateCommandRule` in `delegate-rule.ts`, which a reader may ask too. Only
 * the CLI and the acting folder of the control room's server (`src/app/server/act/`) import this
 * module: neither `api.ts` nor `src/mcp` reaches it (a test checks).
 */
import { DELEGATE_BY } from "../exec/answerer.js";
import type { Who } from "../exec/interventions.js";
import type { Message } from "../exec/message-send.js";
import type { Reopening } from "../exec/reopen-plan.js";
import type { NearMatchAnswer } from "../exec/resolve-task.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { DelegableCommand } from "../registry/delegates.js";
import { delegateActor, delegatingPerson } from "./actor.js";
import { chooseFactory } from "./choose-factory.js";
import type { DelegateActor } from "./delegate.js";
import { delegateCommandRule } from "./delegate-rule.js";
import { locateTask, type TaskSummary } from "./records.js";
import { answerLocated, resolveLocated, type ResolvedWork } from "./resolve.js";
import { reopenLocated, type ReopenedTask } from "./reopen.js";
import type { Runtime } from "./runtime.js";
import {
  cancelLocated,
  pauseLocated,
  resumeLocated,
  retryLocated,
  sendLocated,
  type CancelOptions,
  type FoundTask,
  type PausedTask,
  type PauseOptions,
  type SentMessage,
} from "./task-commands.js";
import {
  answerLocatedVersion,
  type AnsweredVersion,
  type VersionAnswer,
} from "./version-answer.js";

/** The task, and the delegate as the command's event records it. */
interface Given {
  found: FoundTask;
  who: Who;
}

/** The delegate as its command's event records it; throws when no rule gives it the command there. */
function delegateFor(
  runtime: Runtime,
  entry: RegisteredFactory,
  command: DelegableCommand,
  { delegate, channel = "cli", via, interactive }: DelegateActor,
): Who {
  const rule = delegateCommandRule(runtime, entry, command, delegate);
  const who: Who = {
    by: DELEGATE_BY,
    channel,
    actor: delegateActor(delegate, via),
    delegated: { delegate, for: delegatingPerson(runtime), rule },
  };
  if (interactive !== undefined) who.interactive = interactive;
  return who;
}

/** What the command acts with; throws when this delegate may not give it for this task. */
function given(
  runtime: Runtime,
  named: string,
  command: DelegableCommand,
  delegate: DelegateActor,
): Given {
  const found = locateTask(runtime, named);
  return { found, who: delegateFor(runtime, found.entry, command, delegate) };
}

/** `ofs retry <task> --as <delegate>`. */
export function retryTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: DelegateActor & { note?: string },
): TaskSummary {
  const { found, who } = given(runtime, named, "retry", options);
  return retryLocated(found, options, who);
}

/** `ofs reopen <task> --as <delegate>`. */
export async function reopenTaskAsDelegate(
  runtime: Runtime,
  named: string,
  reopening: Reopening,
  delegate: DelegateActor,
): Promise<ReopenedTask> {
  const { found, who } = given(runtime, named, "reopen", delegate);
  return reopenLocated(runtime, found, reopening, who);
}

/** `ofs cancel <task> --as <delegate>`. */
export async function cancelTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: DelegateActor & CancelOptions,
): Promise<TaskSummary> {
  const { found, who } = given(runtime, named, "cancel", options);
  return cancelLocated(runtime, found, options, who);
}

/** `ofs pause <task> --as <delegate>` and `ofs stop <task> --as <delegate>`: each needs its own rule. */
export function pauseTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: DelegateActor & PauseOptions,
): PausedTask {
  const { found, who } = given(runtime, named, options.how, options);
  return pauseLocated(found, options, who);
}

/** `ofs resume <task> --as <delegate>`, of a paused task. */
export function resumeTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: DelegateActor & { note?: string },
): TaskSummary {
  const { found, who } = given(runtime, named, "resume", options);
  return resumeLocated(found, options, who);
}

/** `ofs resolve <task> --as <delegate>`. */
export async function resolveTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: DelegateActor & ResolvedWork,
): Promise<TaskSummary> {
  const { found, who } = given(runtime, named, "resolve", options);
  return resolveLocated(runtime, found, options, who);
}

/** `ofs resolve <task> --confirm | --refuse <sha> --as <delegate>`: the rule is `resolve`'s. */
export function answerNearMatchAsDelegate(
  runtime: Runtime,
  named: string,
  options: DelegateActor & NearMatchAnswer,
): TaskSummary {
  const { found, who } = given(runtime, named, "resolve", options);
  return answerLocated(found, options, who);
}

/** `ofs say <task> --as <delegate>`. */
export async function sendMessageAsDelegate(
  runtime: Runtime,
  named: string,
  message: Message,
  delegate: DelegateActor,
): Promise<SentMessage> {
  const { found, who } = given(runtime, named, "say", delegate);
  return sendLocated(found, message, who);
}

/**
 * `ofs done <version> --as <delegate>`: the rule of `mark` for what is done, and the rule of
 * `reopen` as well when something is wrong.
 */
export async function answerVersionAsDelegate(
  runtime: Runtime,
  answer: VersionAnswer,
  delegate: DelegateActor & { factory?: string },
): Promise<AnsweredVersion> {
  const entry = await chooseFactory(runtime, delegate.factory);
  const mark = delegateFor(runtime, entry, "mark", delegate);
  const reopen =
    answer.wrong.length === 0
      ? mark
      : delegateFor(runtime, entry, "reopen", delegate);
  return answerLocatedVersion(runtime, entry, answer, { mark, reopen });
}
