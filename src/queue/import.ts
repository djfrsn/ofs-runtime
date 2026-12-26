/**
 * Brings plans that are kept as files into the queue: `plans/*.yaml` and `next.yaml` of the branch
 * `plans`, and a folder with the requests. What an import brought once it never brings again, so it
 * can be run any number of times: it adds what is new and fills what is empty, and replaces nothing.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DocumentCandidate } from "../documents/attach.js";
import { parseCriteria } from "../exec/criteria.js";
import type { Store } from "../exec/store.js";
import type { OrderLane } from "../ui/server/plans/order.js";
import type { Plan, PlanFiles } from "../ui/server/plans/read.js";
import { documentsRefusal, withDocuments } from "./documents.js";
import { type Done, orderIn, taskNamed, tasksText } from "./edits.js";
import { type Facts, observe } from "./facts.js";
import { addLane } from "./lanes.js";
import {
  BACKLOG,
  newPlan,
  newTask,
  type Place,
  type Queue,
  QueueError,
  type QueueTask,
} from "./model.js";
import { move } from "./order.js";

/** What a folder of requests has for one task. */
interface Request {
  request?: string;
  criteria?: string[];
  documents: DocumentCandidate[];
}

export interface Requests {
  /** By the ticket, `X-<name>`. */
  byKey: Map<string, Request>;
  /** What was left out, each with the reason. */
  problems: string[];
}

const KEY = "X-";
const CRITERIA = ".criteria.md";
const ATTACHED = ".attach";

function filesIn(folder: string): DocumentCandidate[] {
  return readdirSync(folder)
    .toSorted()
    .filter((name) => statSync(join(folder, name)).isFile())
    .map((name) => ({
      name,
      content: readFileSync(join(folder, name), "utf8"),
      source: `${folder}/${name}`,
    }));
}

/** Reads `<name>.md`, `<name>.criteria.md` and `<name>.attach/` of a folder. */
export function readRequests(folder: string): Requests {
  let names: string[];
  try {
    names = readdirSync(folder).toSorted();
  } catch {
    throw new QueueError(`--requests ${folder}: no such folder`);
  }
  const found: Requests = { byKey: new Map(), problems: [] };
  const of = (name: string): Request => {
    const request = found.byKey.get(KEY + name) ?? { documents: [] };
    found.byKey.set(KEY + name, request);
    return request;
  };
  for (const name of names) {
    const path = join(folder, name);
    const isFolder = statSync(path).isDirectory();
    if (isFolder && name.endsWith(ATTACHED)) {
      const documents = filesIn(path);
      const problem = documentsRefusal(documents);
      if (problem === undefined)
        of(name.slice(0, -ATTACHED.length)).documents = documents;
      else found.problems.push(problem);
    } else if (!isFolder && name.endsWith(CRITERIA)) {
      const { criteria, problem } = parseCriteria(readFileSync(path, "utf8"));
      if (criteria === undefined) found.problems.push(`${name} ${problem}`);
      else
        of(name.slice(0, -CRITERIA.length)).criteria = criteria.map(
          ({ text }) => text,
        );
    } else if (!isFolder && name.endsWith(".md"))
      of(name.slice(0, -".md".length)).request = readFileSync(
        path,
        "utf8",
      ).trim();
  }
  return found;
}

/** Gives a task what it has nothing of. */
function filled(
  store: Store,
  task: QueueTask,
  { request, criteria, documents }: Request,
): QueueTask {
  const next = { ...task };
  if (task.request === "" && request !== undefined) next.request = request;
  if (task.criteria.length === 0 && criteria !== undefined)
    next.criteria = criteria;
  if (task.documents.length === 0)
    next.documents = withDocuments(store, documents);
  return next;
}

/** The label of a group: its title, as the page shows it. */
const labelOf = ({ group, title }: Plan["groups"][number]): string =>
  title ?? group;

function addPlan(queue: Queue, plan: Plan): void {
  const labels = new Map(
    plan.groups.map((group) => [group.group, labelOf(group)]),
  );
  queue.plans.push(
    newPlan(plan.plan, {
      goal: plan.goal,
      file: plan.file,
      paused: plan.paused ?? false,
      releases: plan.releases.map(({ needs, when, raises, released }) => ({
        needs: needs.map((need) => labels.get(need) ?? need),
        when: when ?? null,
        raises: raises ?? null,
        released: released ?? null,
      })),
    }),
  );
}

/** Adds the tasks of the plans that no import brought and that are not there; gives their keys. */
function addTasks(
  queue: Queue,
  plans: readonly Plan[],
  { ended }: Facts,
): Set<string> {
  const added = new Set<string>();
  for (const plan of plans)
    for (const group of plan.groups)
      for (const task of group.tasks) {
        if (queue.tasks.has(task.key) || !isFirst(queue, `task:${task.key}`))
          continue;
        added.add(task.key);
        const state = task.done
          ? "landed"
          : task.dropped
            ? "dropped"
            : "queued";
        queue.tasks.set(
          task.key,
          newTask({
            title: task.title,
            note: task.note ?? null,
            after: [...new Set(task.after)],
            feature: labelOf(group),
            plan: plan.plan,
            pulls: task.landed,
            byPerson: task.by === "person",
            paused: Boolean(plan.paused) && state === "queued",
            // What failed or was cancelled before it came says nothing of it.
            past: state === "queued" ? (ended.get(task.key)?.id ?? null) : null,
            state,
          }),
        );
      }
  return added;
}

/** Whether no import brought it yet; from now on one has. */
function isFirst(queue: Queue, thing: string): boolean {
  if (queue.imported.includes(thing)) return false;
  queue.imported.push(thing);
  return true;
}

/** The order of the files; refuses files that cannot all be read. */
function lanesOf({ unread, order }: PlanFiles): OrderLane[] {
  const [bad] = unread;
  if (bad !== undefined)
    throw new QueueError(
      `nothing was imported: ${bad.file} cannot be read as a plan: ${bad.reason}`,
    );
  if (order === undefined || "lanes" in order) return order?.lanes ?? [];
  const { file, line, key, reason } = order.problem;
  const where = line === undefined ? file : `${file}:${line}`;
  throw new QueueError(
    `nothing was imported: ${where}: ${key === undefined ? "" : `${key} `}${reason}`,
  );
}

/** Puts the added tasks of a lane of the file in the lane of that name; gives those it placed. */
function fillLane(
  queue: Queue,
  { lane: name, tasks }: OrderLane,
  added: ReadonlySet<string>,
  newId: () => string,
): string[] {
  const named = () =>
    queue.lanes.find((one) => one.name?.toLowerCase() === name.toLowerCase());
  // A lane that was renamed or deleted since is not made again.
  if (isFirst(queue, `lane:${name}`) && named() === undefined)
    addLane(queue, name, newId());
  const lane = named();
  const mine = tasks.filter(({ key }) => added.has(key));
  for (const { key, on } of mine) {
    const task = queue.tasks.get(key);
    if (task !== undefined) task.on = on ?? null;
    lane?.tasks.push(key);
  }
  return lane === undefined ? [] : mine.map(({ key }) => key);
}

function importPlans(
  queue: Queue,
  files: PlanFiles,
  facts: Facts,
  newId: () => string,
): Done {
  const { plans } = files;
  const lanes = lanesOf(files);
  for (const plan of plans)
    if (
      isFirst(queue, `plan:${plan.plan}`) &&
      queue.plans.every(({ name }) => name !== plan.plan)
    )
      addPlan(queue, plan);
  const added = addTasks(queue, plans, facts);
  // First, so that no lane is given what has landed.
  observe(queue, facts);
  const placed = new Set(
    lanes.flatMap((lane) => fillLane(queue, lane, added, newId)),
  );
  for (const key of added) {
    const { state } = taskNamed(queue, key);
    if (state !== "landed" && state !== "dropped" && !placed.has(key))
      queue.backlog.push(key);
  }
  return {
    summary: `imported ${tasksText(added.size)} from the branch plans`,
    moved: added.size === 0 ? [] : withNeeds(queue, added),
  };
}

/**
 * Puts each lane in an order that can be worked, with what its tasks need of those that were added.
 * What needs a task that was in the Backlog before goes there instead: that one was set aside.
 */
function withNeeds(queue: Queue, added: ReadonlySet<string>): string[] {
  const setAside = queue.backlog.filter((key) => !added.has(key));
  const moved = move(queue, { keys: setAside, to: BACKLOG, at: 0 });
  for (const lane of queue.lanes) {
    const to: Place = { kind: "lane", lane };
    for (const key of orderIn(queue, to)) {
      const at = lane.tasks.indexOf(key);
      moved.push(...move(queue, { keys: [key], to, at, othersStay: true }));
    }
  }
  return moved;
}

/** What an import reads before it writes. */
export interface Import {
  files?: PlanFiles;
  requests?: Requests;
}

export function importInto(
  queue: Queue,
  store: Store,
  { files, requests }: Import,
  { facts, newId }: { facts: Facts; newId: () => string },
): Done {
  const done: Done =
    files === undefined
      ? { summary: "imported the requests" }
      : importPlans(queue, files, facts, newId);
  if (requests === undefined) return done;
  const notes = [...requests.problems];
  const without: string[] = [];
  for (const [key, request] of requests.byKey) {
    const task = queue.tasks.get(key);
    if (task === undefined) without.push(key);
    else queue.tasks.set(key, filled(store, task, request));
  }
  if (without.length > 0)
    notes.push(
      `no task has the ticket of these requests: ${without.join(", ")}`,
    );
  return {
    ...done,
    summary: `${done.summary}${files === undefined ? "" : ", with their requests"}`,
    notes,
  };
}
