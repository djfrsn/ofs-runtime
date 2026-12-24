/**
 * The task half of `ofs resolve`: `ofs resolve <task> [--commit <sha>] --note "<text>"
 * [--as <delegate>] [--json]` marks a failed or cancelled task as finished by hand (decision 335),
 * and `--confirm <sha>` or `--refuse <sha>` answers the near match that waits on it.
 * The factory half (`ofs resolve <dir>`, the expanded factory) is in `resolve.ts`, which dispatches
 * on the argument; `src/cli/commands/resolve.ts` declares the command.
 */
import { InterventionError } from "../../exec/interventions.js";
import type { NearMatchAnswer } from "../../exec/resolve-task.js";
import {
  answerNearMatchAsDelegate,
  resolveTaskAsDelegate,
} from "../../runtime/delegate-commands.js";
import type { TaskSummary } from "../../runtime/records.js";
import {
  answerNearMatch,
  resolveTask,
  type ResolvedWork,
} from "../../runtime/resolve.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import { resolutionLine } from "../resolution-line.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

const COMMAND = { name: "resolve", action: "resolve a task" } as const;

/** The flags of the task form, as commander hands them over. */
export interface ResolveTaskFlags {
  note?: string;
  commit?: string;
  json?: boolean;
  /** `--as <delegate>`: resolve as a delegate this machine declares, not as a person. */
  as?: string;
  /** `--confirm <sha>`: the near match of that commit is the task's work. */
  confirm?: string;
  /** `--refuse <sha>`: it is not. */
  refuse?: string;
}

/** The answer to a near match the flags give; undefined without one. */
function answerOf(flags: ResolveTaskFlags): NearMatchAnswer | undefined {
  const { confirm, refuse, note } = flags;
  const commit = confirm ?? refuse;
  if (commit === undefined) return undefined;
  if (confirm !== undefined && refuse !== undefined)
    throw new InterventionError("give --confirm or --refuse, not both");
  if (flags.commit !== undefined)
    throw new InterventionError(
      "--commit does not go with --confirm or --refuse, which name the commit",
    );
  const answer: NearMatchAnswer = { isWork: confirm !== undefined, commit };
  if (note !== undefined) answer.note = note;
  return answer;
}

type Giver = ReturnType<typeof commandGiver>;

const answer = (
  runtime: Runtime,
  named: string,
  giver: Giver,
  given: NearMatchAnswer,
): TaskSummary =>
  giver.delegate === undefined
    ? answerNearMatch(runtime, named, { ...giver, ...given })
    : answerNearMatchAsDelegate(runtime, named, { ...giver, ...given });

const resolve = (
  runtime: Runtime,
  named: string,
  giver: Giver,
  work: ResolvedWork,
): Promise<TaskSummary> =>
  giver.delegate === undefined
    ? resolveTask(runtime, named, { ...giver, ...work })
    : resolveTaskAsDelegate(runtime, named, { ...giver, ...work });

/** Runs `ofs resolve <task>`; a missing `--note` is a usage error before anything is written. */
export function resolveTaskAction(
  context: CliContext,
  taskId: string,
  flags: ResolveTaskFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const giver = commandGiver(context, runtime, COMMAND, flags.as);
    const given = answerOf(flags);
    const work: ResolvedWork = { note: flags.note ?? "" };
    if (flags.commit !== undefined) work.commit = flags.commit;
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const task =
      given === undefined
        ? await resolve(runtime, named, giver, work)
        : answer(runtime, named, giver, given);
    if (flags.json) {
      json(context.io, task);
      return EXIT.ok;
    }
    const done =
      given?.isWork === false
        ? `: commit ${given.commit} is recorded as not its work`
        : " and marked resolved";
    context.io.stdout(
      `${taskName(task.id, task.ticket)} in ${task.factory.name} is ${task.status}${done}${asDelegateText(flags.as)}\n`,
    );
    if (task.resolved !== undefined)
      context.io.stdout(`  ${resolutionLine(task.resolved)}\n`);
    return EXIT.ok;
  });
}
