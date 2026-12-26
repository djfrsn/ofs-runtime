/**
 * What the repository, the factory's own tasks and this machine say of queued work: a ticket that a
 * commit of the default branch names has landed, and one whose task was started has started, until
 * that task fails or is cancelled.
 */
import type { Store } from "../exec/store.js";
import type { Naming } from "../ui/server/plans/landed.js";
import { needsDetails, type Queue, type QueueTask } from "./model.js";
import { settle } from "./order.js";
import { followConfig } from "./slots.js";

/** A task of the factory that failed or was cancelled. */
interface Ended {
  id: string;
  state: "failed" | "cancelled";
}

/** What the factory's own tasks say of the tickets they carry. */
interface Tasks {
  /** The task of the factory that does a ticket, or did it and has not landed. */
  begun: ReadonlyMap<string, string>;
  /** The newest task of a ticket that failed or was cancelled. */
  ended: ReadonlyMap<string, Ended>;
}

/** A branch that tasks land on, as the checkout has it. */
export interface Target {
  tip: string;
  /** The newest commit that names each ticket. */
  named: ReadonlyMap<string, Naming>;
}

/** A path a request names, and the newest commit that changed it since the request was written. */
export interface ChangedPath {
  path: string;
  commit: string;
  subject: string;
  /** How many commits before that one changed it too. */
  more: number;
}

/** What changed of the paths a request names. */
export interface Moved {
  /** The commit the details rest on. */
  since: string;
  /** `unread`: git could not say it. */
  paths: ChangedPath[] | "unread";
}

export interface Facts extends Tasks {
  tickets: ReadonlySet<string>;
  pulls: ReadonlySet<number>;
  /** By the name a task gives its branch, `null` for the default one. Absent: git was not asked. */
  targets?: ReadonlyMap<string | null, Target>;
  /** By the key of the task, for those where something changed (`moved.ts`). */
  moved?: ReadonlyMap<string, Moved>;
  /** The slots the machine's config gives the factory, for one that has no number of its own. */
  slots: number;
  /** The name of this machine. */
  here: string;
}

/**
 * One that failed and was resolved is done all the same (`ofs resolve`). `except`: a task that is
 * being created and says nothing yet.
 */
export function tasksIn(store: Store | undefined, except?: string): Tasks {
  const begun = new Map<string, string>();
  const ended = new Map<string, Ended>();
  for (const { id, ticket, status, resolved } of store?.listTasks() ?? []) {
    if (ticket === undefined || id === except) continue;
    if (
      resolved === undefined &&
      (status === "failed" || status === "cancelled")
    )
      ended.set(ticket, { id, state: status });
    else begun.set(ticket, id);
  }
  return { begun, ended };
}

/** The newest commit that names the key on a branch, the default one unless another is given. */
export const namingOf = (
  facts: Facts,
  key: string,
  branch: string | null = null,
): Naming | undefined => facts.targets?.get(branch)?.named.get(key);

/** The commit that names the task's ticket on the branch it lands on, unless somebody went past it. */
export function ticketOn(
  facts: Facts,
  key: string,
  { branch, rests }: QueueTask,
): string | undefined {
  const commit = namingOf(facts, key, branch)?.commit;
  return commit === rests?.ticket ? undefined : commit;
}

const pullsLanded = ({ pulls }: QueueTask, facts: Facts): boolean =>
  pulls.length > 0 && pulls.every((one) => facts.pulls.has(one));

/** Whether what a key names has landed, whether it is in the queue or not. */
export function hasLanded(queue: Queue, facts: Facts, key: string): boolean {
  const task = queue.tasks.get(key);
  if (task === undefined) return facts.tickets.has(key);
  const { state, rests } = task;
  // One that is to be done all the same lands with the next commit that names it.
  const isPast =
    rests !== null &&
    rests.ticket !== null &&
    rests.ticket === namingOf(facts, key)?.commit;
  return (
    state === "landed" ||
    (facts.tickets.has(key) && !isPast) ||
    pullsLanded(task, facts)
  );
}

/** `Mac.local` and `mac` are one machine. */
const machineName = (name: string): string =>
  name.trim().toLowerCase().split(".")[0] ?? "";

export const isHere = ({ on }: QueueTask, { here }: Facts): boolean =>
  on === null || machineName(on) === machineName(here);

/**
 * Whether a task that would start here stays queued though a commit names its ticket: nothing of this
 * factory did it, so it says so in its place and does not go by itself.
 */
const staysQueued = (facts: Facts, key: string, task: QueueTask): boolean =>
  task.state === "queued" &&
  !task.byPerson &&
  !needsDetails(task) &&
  isHere(task, facts) &&
  !pullsLanded(task, facts) &&
  ticketOn(facts, key, task) !== undefined;

/** What the facts say of a task that was queued. */
function found(
  queue: Queue,
  facts: Facts,
  key: string,
  task: QueueTask,
): Pick<QueueTask, "state" | "taskId"> {
  const by = facts.begun.get(key);
  const last = facts.ended.get(key);
  const ended = last?.id === task.past ? undefined : last;
  const hasBegun = by !== undefined || ended !== undefined;
  if (!hasBegun && staysQueued(facts, key, task))
    return { state: "queued", taskId: null };
  // One that landed keeps the task that did it.
  if (hasLanded(queue, facts, key))
    return { state: "landed", taskId: by ?? task.taskId };
  if (by !== undefined) return { state: "started", taskId: by };
  return ended === undefined
    ? { state: "queued", taskId: null }
    : { state: ended.state, taskId: ended.id };
}

const FOLLOWED: readonly QueueTask["state"][] = [
  "queued",
  "started",
  "failed",
  "cancelled",
];

/**
 * Gives each queued task the state the facts say it has, and the lanes their slots; the keys of the
 * tasks that got another state.
 */
export function observe(queue: Queue, facts: Facts): string[] {
  const changed: string[] = [];
  for (const [key, task] of queue.tasks) {
    if (!FOLLOWED.includes(task.state)) continue;
    const { state, taskId } = found(queue, facts, key, task);
    if (state === task.state && taskId === task.taskId) continue;
    // Once it was begun again, what ended before is no longer left out.
    const past = state === "started" ? null : task.past;
    queue.tasks.set(key, { ...task, state, taskId, past });
    changed.push(key);
  }
  followConfig(queue, facts.slots);
  settle(queue);
  return changed;
}
