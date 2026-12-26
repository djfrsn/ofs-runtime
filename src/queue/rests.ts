/**
 * What the details of a queued task rest on (docs/queue.md, "Check again"): the tasks it comes after,
 * the paths its request names, and the commit of the branch it lands on when they were last saved.
 * Only that commit is kept. What has changed since is worked out at each reading, from the store and
 * from what git said (`moved.ts`).
 */
import { isDeepStrictEqual } from "node:util";
import type { QueueField } from "../exec/queue-record.js";
import type { Store } from "../exec/store.js";
import { assertCanChange, type Done, taskNamed } from "./edits.js";
import {
  type ChangedPath,
  type Facts,
  hasLanded,
  namingOf,
  ticketOn,
} from "./facts.js";
import {
  DETAILS,
  type Fields,
  flat,
  needsDetails,
  type Queue,
  type QueueTask,
} from "./model.js";

/** When the store was last told of a task, in clock ms. */
interface Told {
  /** Its details got another text. */
  details: number;
  /** It got the state it has there. */
  state: number;
  isLanded: boolean;
}

type Times = ReadonlyMap<string, Told>;

const NEVER: Told = { details: 0, state: 0, isLanded: false };

export function timesOf(rows: readonly QueueField[]): Times {
  const times = new Map<string, Told>();
  for (const { thing, field, value, at } of rows) {
    if (!thing.startsWith("task:")) continue;
    const key = thing.slice("task:".length);
    const told = { ...(times.get(key) ?? NEVER) };
    if (DETAILS.some((one) => one === field))
      told.details = Math.max(told.details, at);
    if (field === "state")
      Object.assign(told, { state: at, isLanded: value === "landed" });
    times.set(key, told);
  }
  return times;
}

const short = (commit: string): string => commit.slice(0, 9);

/** The longest subject of a commit in a reason. */
const SUBJECT = 100;
const cut = (text: string): string =>
  text.length > SUBJECT ? `${text.slice(0, SUBJECT - 1)}…` : text;

export const ticketWords = (commit: string): string =>
  `its ticket is already on the branch it lands on, in ${short(commit)}`;

/** The queue as it is read, with what was read beside it. */
interface Known {
  queue: Queue;
  facts: Facts;
  times: Times;
}

/** When a key landed. A landing that nobody wrote down yet is of now. */
function landedAt({ queue, facts, times }: Known, key: string): number {
  const { state, isLanded } = times.get(key) ?? NEVER;
  if (isLanded) return state;
  if (queue.tasks.get(key)?.state === "landed") return Infinity;
  return namingOf(facts, key)?.at ?? Infinity;
}

/** What became of a task that this one comes after since its details were saved; undefined for nothing. */
function afterWords(
  known: Known,
  key: string,
  saved: number,
): string | undefined {
  const { queue, facts, times } = known;
  const { details, state } = times.get(key) ?? NEVER;
  // A field that was emptied, such as the last document taken away, has no time of its own.
  const written = queue.tasks.get(key)?.rests?.written ?? 0;
  if (hasLanded(queue, facts, key)) {
    if (landedAt(known, key) <= saved) return undefined;
    const commit = namingOf(facts, key)?.commit;
    const where = commit === undefined ? "" : ` in ${short(commit)}`;
    return `${key}, which it comes after, landed${where}`;
  }
  if (queue.tasks.get(key)?.state === "dropped")
    return state > saved
      ? `${key}, which it comes after, was dropped`
      : undefined;
  return Math.max(details, written) > saved
    ? `the details of ${key}, which it comes after, were changed`
    : undefined;
}

function afterLines(known: Known, key: string): string[] {
  const { queue, times } = known;
  const { after = [], rests } = queue.tasks.get(key) ?? {};
  const saved = rests?.at ?? times.get(key)?.details ?? 0;
  return after.flatMap((one) => afterWords(known, one, saved) ?? []);
}

function pathWords({ path, commit, subject, more }: ChangedPath): string {
  const others =
    more === 0
      ? ""
      : `, and in ${more} ${more === 1 ? "commit" : "commits"} before it`;
  return `${path} changed in ${short(commit)} (${cut(subject)})${others}`;
}

function pathLines(facts: Facts, key: string, { rests }: QueueTask): string[] {
  const moved = facts.moved?.get(key);
  // Saved again since git was asked: the next reading asks it anew.
  if (moved === undefined || moved.since !== rests?.commit) return [];
  if (moved.paths !== "unread") return moved.paths.map(pathWords);
  return [
    `git cannot say what changed since ${short(moved.since)}, the commit it was written at`,
  ];
}

/** Why the details of a queued task are to be checked again, each reason in a line; often none. */
export function checkAgain(
  queue: Queue,
  facts: Facts,
  times: Times,
  key: string,
): string[] {
  const task = queue.tasks.get(key);
  if (task?.state !== "queued" || needsDetails(task)) return [];
  const commit = ticketOn(facts, key, task);
  return [
    ...(commit === undefined ? [] : [ticketWords(commit)]),
    ...afterLines({ queue, facts, times }, key),
    ...pathLines(facts, key, task),
  ];
}

/** What a task that is started is told at the end of its request; empty when nothing changed. */
export function sinceSection(
  { rests }: QueueTask,
  lines: readonly string[],
): string {
  if (lines.length === 0) return "";
  const commit = rests?.commit ?? null;
  const at = commit === null ? "" : `, at commit ${short(commit)}`;
  return `

## Changed since this was written

The text above was written earlier${at}. Since then:

${lines.map((line) => `- ${line}`).join("\n")}

Read these changes before you design: part of the work may be there already, or stand in another way.`;
}

/** Says that the details of a task were read again and still hold: what changed until now counts no more. */
export function lookedAt(queue: Queue, key: string): Done {
  assertCanChange(key, taskNamed(queue, key));
  return { summary: `looked at ${key} again`, task: key, saved: key };
}

/** What the details of a task that is saved now rest on. `old`: its fields before. */
function restsNow(
  facts: Facts,
  key: string,
  { state, branch, rests }: QueueTask,
  old: ReadonlyMap<string, unknown> | undefined,
): Pick<NonNullable<QueueTask["rests"]>, "commit" | "ticket"> {
  const target = facts.targets?.get(branch);
  // Git did not say where the branch is: what was known of it before still holds.
  if (target === undefined)
    return { commit: rests?.commit ?? null, ticket: rests?.ticket ?? null };
  // Nothing was said of its ticket while it was a draft or had no details: that is still to come.
  const wasSaid =
    state !== "draft" && old?.has("request") === true && old.has("criteria");
  const ticket = wasSaid ? target.named.get(key)?.commit : undefined;
  return { commit: target.tip, ticket: ticket ?? null };
}

/**
 * Notes what the details rest on: for each task that has others in `next` than in `before`, and for
 * `saved`, whose details may be as they were, when something had changed since. Inside the write.
 */
export function noteSaved(
  store: Store,
  before: Fields,
  next: Queue,
  facts: Facts,
  saved: string | undefined,
): void {
  const now = flat(next);
  const isOther = (key: string): boolean => {
    const [old, has] = [before, now].map((fields) => fields.get(`task:${key}`));
    return DETAILS.some(
      (field) => !isDeepStrictEqual(old?.get(field), has?.get(field)),
    );
  };
  const holds = (
    key: string,
    { rests }: QueueTask,
    then: ReturnType<typeof restsNow>,
  ) => {
    const times = timesOf(store.queue.fields());
    return (
      rests?.commit === then.commit &&
      rests.ticket === then.ticket &&
      afterLines({ queue: next, facts, times }, key).length === 0
    );
  };
  for (const [key, task] of next.tasks) {
    const isChanged = isOther(key);
    if (!isChanged && key !== saved) continue;
    const old = before.get(`task:${key}`);
    const then = restsNow(facts, key, task, old);
    if (!isChanged && holds(key, task, then)) continue;
    const at = store.now();
    const written = isChanged ? at : (task.rests?.written ?? 0);
    next.tasks.set(key, { ...task, rests: { ...then, at, written } });
  }
}
