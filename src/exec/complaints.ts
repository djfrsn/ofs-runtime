/**
 * Complaints (docs/complaints.md): a worker whose stage is done may say, beside its outputs, what
 * slowed it down. Here is what the runtime asks for, how it reads the answer and what it records.
 * Nothing here can refuse a result or decide where a task goes.
 */
import { join, relative } from "node:path";
import { COMPLAINT_KINDS, givenKind } from "./complaint-kinds.js";
import { isObject } from "../load/json.js";
import type { Json, JsonObject } from "../model/types.js";
import { textOf } from "../numbers/payload.js";
import type { StageSettings } from "./config.js";
import { newEvent, type EventContext, type NewEvent } from "./events.js";
import type { Complaint } from "./events/complaint.js";
import { taskWorkspaceSpellings } from "./home.js";
import type { Store } from "./store.js";

/** The most complaints of one visit of a stage. */
const MOST = 2;
/** The longest text of one part, in characters. */
const PART_LIMIT = 1000;

/** Whether the factory's agents are asked: `x-ofs.complaints` of factory.yaml, on unless `false`. */
export function complaintsAsked(factoryData: JsonObject): boolean {
  const x = factoryData["x-ofs"];
  return !isObject(x) || x["complaints"] !== false;
}

/** What a stage that may change files is told after its result protocol; "" for any other stage. */
export function complaintsPrompt(asked: boolean, stage: StageSettings): string {
  const changesCode =
    stage.review === undefined &&
    stage.deliver === undefined &&
    stage.readOnly !== true;
  return asked && changesCode ? `\n\n${ASK}` : "";
}

const ASK = [
  'What slowed you down? Beside `outputs`, the block of a `done` result may carry the worst two things at most: `"complaints": [{"what": "<what happened>", "how": "<how to see it again>", "cost": "<minutes, turns or runs>"}]`. None is a good answer.',
  "A complaint is about the repository, its tests, scripts or documents, or the factory, never about the request or a person. Do not fix it, do not spend a turn finding out more, and do not repeat one you gave before.",
  `Name its kind too, as "kind": ${COMPLAINT_KINDS.map(({ id }) => `\`${id}\``).join(", ")}.`,
].join("\n");

/** One part of a complaint without control characters, cut to its limit; undefined when it says nothing. */
function part(value: Json | undefined): string | undefined {
  const text = textOf(value)
    ?.replace(/(?![\n\t])\p{Cc}/gu, "")
    .trim();
  if (text === undefined || text === "") return undefined;
  return text.length > PART_LIMIT ? `${text.slice(0, PART_LIMIT - 1)}…` : text;
}

/** The first two whole complaints of a result; what is malformed is left out. */
export function readComplaints(value: Json | undefined): Complaint[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry) => {
      if (!isObject(entry)) return [];
      const what = part(entry["what"]);
      const how = part(entry["how"]);
      const cost = part(entry["cost"]);
      if (what === undefined || how === undefined || cost === undefined)
        return [];
      const complaint: Complaint = { what, how, cost };
      const kind = givenKind(textOf(entry["kind"]));
      if (kind !== undefined) complaint.kind = kind;
      return [complaint];
    })
    .slice(0, MOST);
}

/** The folder the task works in, `cwd`, as a text may spell it: the longest spelling first. */
const spellings = (store: Store, taskId: string, cwd: string): string[] => {
  const roots = taskWorkspaceSpellings(store.paths, taskId);
  const below = relative(roots[0] ?? cwd, cwd);
  return roots
    .map((root) => join(root, below))
    .toSorted((a, b) => b.length - a.length);
};

/**
 * The events of a result's complaints. A visit that is asked again gives its whole result again, so
 * one the task has already said is not recorded twice, and a visit never has more than two. The
 * task's own folder, `cwd`, is left out of the texts: a file is then named as the repository names
 * it, and the same in every task.
 */
export function complaintEvents(
  store: Store,
  at: { taskId: string; visit: number; cwd: string },
  given: readonly Complaint[] | undefined,
  ctx: EventContext,
): NewEvent[] {
  if (given === undefined) return [];
  const before = store.eventsOf(at.taskId, ["complaint.reported"]);
  const said = new Set(before.map(({ payload }) => payload.what));
  const inVisit = before.filter(
    ({ stage, payload }) => stage === ctx.stage && payload.visit === at.visit,
  );
  const folders = spellings(store, at.taskId, at.cwd);
  const inside = (text: string) =>
    folders.reduce(
      (rest, folder) =>
        rest.replaceAll(`${folder}/`, "").replaceAll(`${folder}\\`, ""),
      text,
    );
  const events: NewEvent[] = [];
  for (const one of given) {
    const what = inside(one.what);
    if (said.has(what) || inVisit.length + events.length >= MOST) continue;
    said.add(what);
    const { visit } = at;
    const payload = { ...one, visit, what, how: inside(one.how) };
    events.push(newEvent("complaint.reported", payload, ctx));
  }
  return events;
}
