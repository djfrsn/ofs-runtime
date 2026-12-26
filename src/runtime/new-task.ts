/**
 * A task to be started, as every door hands it over (`ofs run`, `start_task`, the control room, a
 * poll, a schedule), and the one place its fields are checked. What only the factory can say, such
 * as whether it has the stage or requires criteria, is checked when the factory is read
 * (`startTask`, `api.ts`).
 */
import { ticketKeyProblem } from "../deliver/tracker.js";
import {
  documentsProblem,
  type DocumentCandidate,
} from "../documents/attach.js";
import type { Actor } from "../exec/actor.js";
import {
  criteriaOf,
  criteriaOfEntries,
  parseCriteria,
} from "../exec/criteria.js";
import { parseEffort } from "../exec/effort.js";
import type { TaskTrigger } from "../exec/events.js";
import type { StartAt } from "../exec/branch-choice-types.js";
import type { TaskDescription } from "../exec/events/task.js";
import {
  startName,
  taskNameProblem,
  type NamedItem,
} from "../exec/task-name.js";
import { isTier } from "../review/risk.js";
import type { CausedBy } from "./cause.js";
import type { Purpose } from "./entry-stage.js";
import { LookupError } from "./records.js";

export interface NewTask {
  request: string;
  /** Start at this stage instead of the blueprint's start. */
  entryStage?: string | undefined;
  /** A declared risk tier for review stages (docs/review.md). It can raise the tier, never lower it. */
  risk?: string | undefined;
  /** The ticket this task belongs to, as the key of the factory's tracker (docs/delivery.md). */
  ticket?: string | undefined;
  /**
   * A friendly name for the task, shown where the task is. Without one the task gets the title of
   * its `item`, or a name derived from the request.
   */
  name?: string | undefined;
  /** The poll's item this task is for, as far as it names the task. Never given by a person. */
  item?: NamedItem | undefined;
  /**
   * The reasoning level this task asks for: `<level>` for the implementer, `<role>=<level>` for
   * another role (docs/cli.md). It replaces the `reasoningLevel` of that role for this task only.
   */
  effort?: readonly string[] | undefined;
  /** The acceptance criteria, one in each entry; an empty list gives none. */
  criteria?: readonly string[] | undefined;
  /** Each entry of `criteria` is one criterion, also when its text is a list: a queued task's are. */
  criteriaAsGiven?: boolean | undefined;
  /** The acceptance criteria as the text of a criteria file, in place of the list. */
  criteriaText?: string | undefined;
  /** Documents attached to the task (docs/execution.md). */
  documents?: readonly DocumentCandidate[] | undefined;
  /**
   * Start on top of another task of the same factory: its task id, or a ticket key only one task
   * of that factory carries (docs/delivery.md, decision 403).
   */
  onto?: string | undefined;
  /**
   * The branch of the repository the task starts from and lands on (`ofs run --branch`), in place
   * of the one its factory declares or the default branch (`task-target.ts`). `auto`: a model
   * chooses it when the task begins (`branch-choice.ts`).
   */
  targetBranch?: string | undefined;
  /**
   * The branch the task lands on (`ofs run --lands-in`), when that is another than the one it
   * starts from. Not beside `auto` or `onto`, which say where the task lands.
   */
  landsIn?: string | undefined;
  /** The landed task that caused what this one is to mend (`cause.ts`). */
  causedBy?: CausedBy | undefined;
  /** The automation that starts this task (docs/execution.md). Never given by a person or an agent. */
  trigger?: TaskTrigger | undefined;
  /**
   * The branch of a task for an item the poll claimed (`claimedBranchName`), in place of the
   * usual `ofs/<key>-<task id>`. Never given by a person or an agent.
   */
  branch?: string | undefined;
  /**
   * Start at the stage that proposes an improvement or checks a merged change, which no other
   * start may name. Only `improve.ts` and `qa-check.ts` set it.
   */
  purpose?: Purpose | undefined;
  /** The commit the task's branch starts at, in place of its target's tip (`qa-check.ts`). */
  startAt?: StartAt | undefined;
  /** Who starts it. */
  actor?: Actor | undefined;
}

/** A field that is wrong, whatever the factory: no task exists. A door may word it its own way. */
export class NewTaskError extends LookupError {
  readonly field: keyof NewTask;
  readonly problem: string;

  constructor(
    field: keyof NewTask,
    problem: string,
    message = `${field}: ${problem}`,
  ) {
    super(message);
    this.field = field;
    this.problem = problem;
  }
}

function checkedCriteria({
  criteria = [],
  criteriaAsGiven = false,
  criteriaText: text,
}: NewTask): TaskDescription["criteria"] {
  if (text === undefined && criteria.length === 0) return undefined;
  const ofList = criteriaAsGiven ? criteriaOf : criteriaOfEntries;
  const read = text === undefined ? ofList(criteria) : parseCriteria(text);
  if (read.criteria !== undefined) return read.criteria;
  const form = text === undefined ? "list" : "text";
  throw new NewTaskError(
    "criteria",
    read.problem,
    `criteria: the ${form} ${read.problem}`,
  );
}

function checkedEffort(given: readonly string[]): TaskDescription["effort"] {
  const read = parseEffort(given);
  if ("problem" in read) throw new NewTaskError("effort", read.problem);
  return Object.keys(read.effort).length === 0 ? undefined : read.effort;
}

/** Why the task cannot be given a branch to land on, or undefined. */
function landsInProblem({
  landsIn,
  onto,
  targetBranch,
}: NewTask): string | undefined {
  if (landsIn === undefined) return undefined;
  if (onto !== undefined)
    return "it cannot be given together with onto: a task on top of another lands where that one does";
  return targetBranch === "auto"
    ? "it cannot be given together with the branch auto: the task lands on the branch that is chosen"
    : undefined;
}

/** What `task.created` records of the task's own fields; throws `NewTaskError` for a wrong one. */
export function checkedNewTask(task: NewTask): TaskDescription {
  const { risk, ticket, name, trigger, branch, startAt, actor } = task;
  const request = task.request.trim();
  if (request === "")
    throw new NewTaskError("request", "a request may not be empty");
  if (risk !== undefined && !isTier(risk)) {
    const problem = `must be low, medium or high, not ${JSON.stringify(risk)}`;
    throw new NewTaskError("risk", problem, `risk ${problem}`);
  }
  // A key is checked before it can reach an address of the tracker, a branch name or a command
  // that names a task.
  const noKey = ticket === undefined ? undefined : ticketKeyProblem(ticket);
  if (noKey !== undefined)
    throw new NewTaskError(
      "ticket",
      noKey,
      `ticket ${JSON.stringify(ticket)} is not a ticket key: ${noKey}`,
    );
  const noName = name === undefined ? undefined : taskNameProblem(name);
  if (noName !== undefined) throw new NewTaskError("name", noName);
  if (task.targetBranch !== undefined && task.onto !== undefined)
    throw new NewTaskError(
      "targetBranch",
      "a branch and onto cannot be given together: a task on top of another starts from that task's branch and lands where that one does",
    );
  const landing = landsInProblem(task);
  if (landing !== undefined) throw new NewTaskError("landsIn", landing);
  const effort = checkedEffort(task.effort ?? []);
  const criteria = checkedCriteria(task);
  const noDocuments = documentsProblem(task.documents ?? []);
  if (noDocuments !== undefined)
    throw new NewTaskError("documents", noDocuments);
  return {
    request,
    risk,
    ticket,
    ...startName(task),
    effort,
    criteria,
    trigger,
    branch,
    startAt,
    actor,
  };
}
