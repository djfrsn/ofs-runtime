/**
 * Gives a person's command for a task as a delegate: `ofs retry | cancel | resolve | say <task>
 * --as <delegate>` (docs/cli.md), for an agent that acts for a person under a name the person
 * declared in the machine config, with the factories and the commands it is given
 * (`delegates.<name>.commands`, docs/config.md).
 *
 * Like a delegate's answer to a gate (`delegate.ts`) this is not the human channel: it may come
 * from a coding agent's shell and from a terminal nobody sits at. What is checked is that the
 * command does not run inside an agent session the runtime itself started, and that one rule of
 * this delegate names both the task's factory and the command. What the command then does is what
 * it does for a person (`task-commands.ts`, `resolve.ts`); its event names the delegate, the
 * person it acted for and the rule.
 *
 * Only the CLI imports this module: neither `api.ts` nor `src/mcp` reaches it (a test checks).
 */
import { DELEGATE_BY } from "../exec/answerer.js";
import type { Who } from "../exec/interventions.js";
import type { NearMatchAnswer } from "../exec/resolve-task.js";
import {
  commandRuleFor,
  type CommandRule,
  type DelegableCommand,
} from "../registry/delegates.js";
import { delegateActor, delegatingPerson } from "./actor.js";
import { DelegateError, refuseInsideAgentSession } from "./delegate-rule.js";
import { locateTask, type TaskSummary } from "./records.js";
import { answerLocated, resolveLocated, type ResolvedWork } from "./resolve.js";
import type { Runtime } from "./runtime.js";
import {
  cancelLocated,
  retryLocated,
  sendLocated,
  type CancelOptions,
  type FoundTask,
  type Message,
  type SentMessage,
} from "./task-commands.js";

/** Who gives the command, as the CLI knows it. */
interface CommandDelegate {
  delegate: string;
  /** Whether the command ran in an interactive terminal; recorded in the event. */
  interactive: boolean;
}

/** What each command does, for a refusal. */
const ACTIONS = {
  retry: "retry a task",
  cancel: "cancel a task",
  resolve: "resolve a task",
  say: "write to a task",
} satisfies Record<DelegableCommand, string>;

/** The rule that gives `delegate` the command in this factory, or the refusal that names it. */
function allowingRule(
  runtime: Runtime,
  factory: FoundTask["entry"],
  command: DelegableCommand,
  delegate: string,
): CommandRule {
  const mapping = runtime.config().delegates?.[delegate];
  const rule = mapping && commandRuleFor(mapping, factory, command);
  if (rule !== undefined) return rule;
  const name = JSON.stringify(delegate);
  const missing =
    mapping === undefined
      ? `this machine declares no delegate ${name}`
      : `no rule of delegate ${name} gives it ${command} in factory ${factory.name}`;
  throw new DelegateError(
    `refusing to ${ACTIONS[command]} as ${delegate}: ${missing}. The rule that would allow it, which a person declares in config.yaml (docs/config.md): delegates.${delegate}.commands: [{ factory: ${factory.name}, commands: [${command}] }].`,
  );
}

/** The task, and the delegate as the command's event records it. */
interface Given {
  found: FoundTask;
  who: Who;
}

/** What the command acts with; throws when this delegate may not give it for this task. */
function given(
  runtime: Runtime,
  named: string,
  command: DelegableCommand,
  { delegate, interactive }: CommandDelegate,
): Given {
  refuseInsideAgentSession(
    runtime,
    delegate,
    ACTIONS[command],
    "a worker of a task is nobody's delegate",
  );
  const found = locateTask(runtime, named);
  const rule = allowingRule(runtime, found.entry, command, delegate);
  const who: Who = {
    by: DELEGATE_BY,
    channel: "cli",
    interactive,
    actor: delegateActor(delegate),
    delegated: { delegate, for: delegatingPerson(runtime), rule },
  };
  return { found, who };
}

/** `ofs retry <task> --as <delegate>`. */
export function retryTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: CommandDelegate & { note?: string },
): TaskSummary {
  const { found, who } = given(runtime, named, "retry", options);
  return retryLocated(found, options, who);
}

/** `ofs cancel <task> --as <delegate>`. */
export async function cancelTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: CommandDelegate & CancelOptions,
): Promise<TaskSummary> {
  const { found, who } = given(runtime, named, "cancel", options);
  return cancelLocated(runtime, found, options, who);
}

/** `ofs resolve <task> --as <delegate>`. */
export async function resolveTaskAsDelegate(
  runtime: Runtime,
  named: string,
  options: CommandDelegate & ResolvedWork,
): Promise<TaskSummary> {
  const { found, who } = given(runtime, named, "resolve", options);
  return resolveLocated(runtime, found, options, who);
}

/** `ofs resolve <task> --confirm | --refuse <sha> --as <delegate>`: the rule is `resolve`'s. */
export function answerNearMatchAsDelegate(
  runtime: Runtime,
  named: string,
  options: CommandDelegate & NearMatchAnswer,
): TaskSummary {
  const { found, who } = given(runtime, named, "resolve", options);
  return answerLocated(found, options, who);
}

/** `ofs say <task> --as <delegate>`. */
export async function sendMessageAsDelegate(
  runtime: Runtime,
  named: string,
  message: Message,
  delegate: CommandDelegate,
): Promise<SentMessage> {
  const { found, who } = given(runtime, named, "say", delegate);
  return sendLocated(runtime, found, message, who);
}
