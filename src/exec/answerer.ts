/**
 * What a gate's answer in the log says, read in one way by every reader.
 *
 * Who gave it, in words: a gate is answered by a person (`by: "human"`) or by a named delegate of
 * one (`by: "delegate"` with the delegate's name, docs/cli.md). And the acceptance criteria in
 * force after it: an answer that sends the task back to work can replace the ones given with the
 * request (`ofs answer --criteria`). That reader is here and not in `criteria.ts` so that a
 * command that only reads the log loads no module more for it. For the same reason the reader of
 * a task's recorded decisions is at the end of this module (`decisions.ts` writes them): an
 * answer's text can name one.
 */
import { z } from "zod";
import type { Actor } from "./actor.js";
import type {
  CriterionOp,
  EventType,
  OfsEvent,
  TaskCriterion,
} from "./events.js";

/** The `by` of a `gate.answered` event written by `ofs answer --as`. */
export const DELEGATE_BY = "delegate";

/**
 * `foreman-bot (delegate)` for a delegate's answer, and the plain `by` for anyone else. A record
 * that says `by: "delegate"` and names no delegate is left as it stands: the log is the truth,
 * and this function does not invent a name for one that was written without it.
 */
export function answererText(by: string, delegate?: string): string {
  return delegate === undefined || delegate === ""
    ? by
    : `${delegate} (${DELEGATE_BY})`;
}

/** The actor of the last answer of a gate in its task's log; undefined when that names none. */
export function gateAnswerActor(
  events: readonly OfsEvent[],
  gateId: string,
): Actor | undefined {
  const answer = events.findLast(
    (e) => e.type === "gate.answered" && e.payload.gateId === gateId,
  );
  return answer?.type === "gate.answered" ? answer.payload.actor : undefined;
}

/** The event types `criteriaInForce` reads; `store.eventsOf` is given this list. */
export const CRITERIA_EVENTS = [
  "task.created",
  "gate.answered",
] as const satisfies readonly EventType[];

/** The answer that replaced a task's criteria: at which gate, by whom and when. */
export interface CriteriaChange {
  gate: string;
  /** Who answered, in words: `human`, or `foreman-bot (delegate)`. */
  by: string;
  /** Time of the answer's event; absent when the events the reader was given carry none. */
  at?: string;
}

/** A task's criteria in force, and the answer they come from when one replaced the first ones. */
export interface CriteriaInForce {
  criteria: TaskCriterion[];
  change?: CriteriaChange;
}

/** The fields of a logged event read here. `OfsEvent` fits it. */
interface CriteriaEvent {
  type: string;
  time?: string;
  payload: unknown;
}

const Criteria = z.array(z.object({ id: z.string(), text: z.string() }));
/** The criteria `task.created` carries, as a reader of any log sees them: odd values give none. */
const Created = z.object({ criteria: Criteria.catch([]) });
const Id = z.object({ id: z.string() });
const Text = Id.extend({ text: z.string() });
/** The changes an answer lists item by item; a list a reader cannot take is read as none. */
const Ops = z.array(
  z.discriminatedUnion("op", [
    Text.extend({ op: z.literal("add") }),
    Id.extend({ op: z.literal("remove") }),
    Text.extend({ op: z.literal("change") }),
  ]),
);
/** An answer that carries criteria; any other answer does not fit it and changes nothing. */
const Replacing = z.object({
  gate: z.string(),
  by: z.string(),
  delegate: z.string().optional(),
  criteria: Criteria.min(1),
  criteriaOps: Ops.optional().catch(undefined),
});

/** What an answer that carries criteria says: the list, the answer, and its own account of the changes. */
type Replaced = Required<CriteriaInForce> & { ops?: CriterionOp[] };

function replaced(event: CriteriaEvent): Replaced | undefined {
  if (event.type !== "gate.answered") return undefined;
  const { data } = Replacing.safeParse(event.payload);
  if (data === undefined) return undefined;
  const change: CriteriaChange = {
    gate: data.gate,
    by: answererText(data.by, data.delegate),
  };
  if (event.time !== undefined) change.at = event.time;
  const out: Replaced = { criteria: data.criteria, change };
  if (data.criteriaOps !== undefined) out.ops = data.criteriaOps;
  return out;
}

/** The criteria an answer put in force; undefined for any other event. */
export function replacedCriteria(
  event: CriteriaEvent,
): Required<CriteriaInForce> | undefined {
  const found = replaced(event);
  return found && { criteria: found.criteria, change: found.change };
}

/**
 * The criteria in force after `events`: those of the last answer that replaced them, else those
 * given with the request. Empty for a task without any.
 */
export function criteriaInForce(
  events: readonly CriteriaEvent[],
): CriteriaInForce {
  let inForce: CriteriaInForce = { criteria: [] };
  for (const event of events) {
    if (event.type === "task.created")
      inForce = {
        criteria: Created.safeParse(event.payload).data?.criteria ?? [],
      };
    else inForce = replacedCriteria(event) ?? inForce;
  }
  return inForce;
}

/** The change in words: `changed at gate ship by human at 2026-03-09T09:12:00.000Z`. */
export function criteriaChangeText(change: CriteriaChange): string {
  const at = change.at === undefined ? "" : ` at ${change.at}`;
  return `changed at gate ${change.gate} by ${change.by}${at}`;
}

/** One thing that happened to a criterion: when, and at which gate by whom when an answer did it. */
interface CriterionStep {
  what: "added" | "changed" | "removed";
  /** The text it was given by this step; absent for a removal. */
  text?: string;
  /** Time of the event; absent when the events the reader was given carry none. */
  at?: string;
  /** Who answered, in words; absent for a criterion given with the request. */
  by?: string;
  /** The gate of the answer; absent for a criterion given with the request. */
  gate?: string;
}

/** A criterion a task has had, in force or removed, and what happened to it, oldest first. */
export interface CriterionHistory {
  id: string;
  /** Its latest text. */
  text: string;
  removed: boolean;
  steps: CriterionStep[];
}

/** What happened to one criterion over a stretch of the log, as one word. */
export interface CriterionChange {
  id: string;
  what: CriterionStep["what"];
}

/**
 * What answers at gates did to the criteria after the first `from` events: one entry per
 * criterion that is now another than it was then. One added and removed again in that stretch
 * was never seen at either end and is left out.
 */
export function criteriaChangesSince(
  events: readonly CriteriaEvent[],
  from: number,
): CriterionChange[] {
  const then = criteriaHistory(events.slice(0, from));
  // The history only grows at its end and within its items, so the two line up by position.
  return criteriaHistory(events).flatMap((now, at): CriterionChange[] => {
    const was = then[at];
    if (was === undefined)
      return now.removed ? [] : [{ id: now.id, what: "added" }];
    if (now.removed)
      return was.removed ? [] : [{ id: now.id, what: "removed" }];
    return now.text === was.text ? [] : [{ id: now.id, what: "changed" }];
  });
}

/** Whether the answer's own `ops`, applied to the criteria `live` before it, give `criteria`. */
function opsGive(
  live: readonly CriterionHistory[],
  ops: readonly CriterionOp[],
  criteria: readonly TaskCriterion[],
): boolean {
  const after = new Map(live.map((c) => [c.id, c.text]));
  for (const op of ops) {
    if (op.op === "add" ? after.has(op.id) : !after.has(op.id)) return false;
    if (op.op === "remove") after.delete(op.id);
    else after.set(op.id, op.text);
  }
  return (
    after.size === criteria.length &&
    criteria.every((c) => after.get(c.id) === c.text)
  );
}

/** A replacement that says nothing of single items: every criterion before it goes, every one of it comes. */
function wholeReplacement(
  live: readonly CriterionHistory[],
  criteria: readonly TaskCriterion[],
): CriterionOp[] {
  return [
    ...live.map((c): CriterionOp => ({ op: "remove", id: c.id })),
    ...criteria.map((c): CriterionOp => ({ op: "add", ...c })),
  ];
}

/**
 * Every criterion the task has had, with what happened to it: given with the request, then
 * added, changed or removed by an answer at a gate (`gate.answered` with `criteriaOps`). Read
 * from the same two event types as `criteriaInForce`, and nothing else is stored for it.
 *
 * An answer without `criteriaOps` (a log written before ids were kept), or whose ops do not
 * give its `criteria`, is read as a whole replacement: such a log gives `AC1` again to another
 * criterion, so the earlier `AC1` ends there as removed and the later one is an item of its own.
 */
export function criteriaHistory(
  events: readonly CriteriaEvent[],
): CriterionHistory[] {
  const all: CriterionHistory[] = [];
  const add = (c: TaskCriterion, step: Omit<CriterionStep, "what">) => {
    const first: CriterionStep = { what: "added", text: c.text, ...step };
    all.push({ id: c.id, text: c.text, removed: false, steps: [first] });
  };
  for (const event of events) {
    const at = event.time === undefined ? {} : { at: event.time };
    if (event.type === "task.created") {
      const given = Created.safeParse(event.payload).data?.criteria ?? [];
      for (const c of given) add(c, at);
      continue;
    }
    const answer = replaced(event);
    if (answer === undefined) continue;
    const { gate, by } = answer.change;
    const step = { ...at, by, gate };
    const live = all.filter((c) => !c.removed);
    const ops =
      answer.ops !== undefined && opsGive(live, answer.ops, answer.criteria)
        ? answer.ops
        : wholeReplacement(live, answer.criteria);
    for (const op of ops) {
      const item = live.find((c) => c.id === op.id);
      if (op.op === "add") add(op, step);
      else if (item === undefined) continue;
      else if (op.op === "remove") {
        item.removed = true;
        item.steps.push({ what: "removed", ...step });
      } else {
        item.text = op.text;
        item.steps.push({ what: "changed", text: op.text, ...step });
      }
    }
  }
  return all;
}

// --- recorded decisions (`x-ofs.decisions`, `decisions.ts`, docs/execution.md) ---------------

/** An id in running text: `D2` as a word of its own. */
const ID_IN_TEXT = /\bD[1-9]\d*\b/g;

/** One entry of the list as a stage's turn gives it; the runtime adds the id. */
export const DecisionEntry = z.object({
  unclear: z.string(),
  chosen: z.string(),
  alternative: z.string(),
  where: z.string().exactOptional(),
  changes: z.string().exactOptional(),
});
const Recorded = DecisionEntry.extend({ id: z.string() });

/** One decision of a task, as the log holds it. */
export interface TaskDecision extends z.infer<typeof Recorded> {
  /** The stage and the visit that recorded it, and when. */
  stage: string;
  visit: number;
  at?: string;
  /**
   * Who decided: the worker, adapter and model of the `output.accepted` that holds it, which is
   * the worker as the task runs it and the model it is configured with. A model name the agent
   * itself reported is on the visit's `turn.completed`.
   */
  worker?: string;
  adapter?: string;
  model?: string;
  /** The later decision that replaced this one; absent while it is open. */
  changedBy?: string;
  /** The gates whose answer named this decision's id in its text. */
  namedIn?: string[];
}

/** The fields of a logged event `taskDecisions` reads. */
interface DecisionEvent {
  type: string;
  stage?: string;
  time?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  payload: unknown;
}

/** The event types `taskDecisions` reads; `store.eventsOf` is given this list. */
export const DECISION_EVENTS = ["output.accepted", "gate.answered"] as const;

const Accepted = z.object({
  decisions: z.literal(true),
  visit: z.number(),
  outputs: z.object({ decisions: z.array(Recorded) }),
});
const Answered = z.object({ gateId: z.string(), text: z.string() });

/** An answer at a gate: every decision its text names by id is noted as named there. */
function noteNamed(all: TaskDecision[], event: DecisionEvent): void {
  const answered = Answered.safeParse(event.payload);
  if (!answered.success) return;
  const { gateId, text: said } = answered.data;
  for (const [id] of said.matchAll(ID_IN_TEXT)) {
    const named = all.find((d) => d.id === id);
    if (named !== undefined && !named.namedIn?.includes(gateId))
      named.namedIn = [...(named.namedIn ?? []), gateId];
  }
}

/** The accepted outputs of a declaring stage: its entries join the list, with who made them. */
function noteRecorded(all: TaskDecision[], event: DecisionEvent): void {
  const accepted = Accepted.safeParse(event.payload);
  if (!accepted.success) return;
  for (const entry of accepted.data.outputs.decisions) {
    const changed = all.find((d) => d.id === entry.changes);
    if (changed !== undefined) changed.changedBy = entry.id;
    const decision: TaskDecision = {
      ...entry,
      stage: event.stage ?? "?",
      visit: accepted.data.visit,
    };
    if (event.time !== undefined) decision.at = event.time;
    if (event.worker !== undefined) decision.worker = event.worker;
    if (event.adapter !== undefined) decision.adapter = event.adapter;
    if (event.model !== undefined) decision.model = event.model;
    all.push(decision);
  }
}

/**
 * Every decision of a task, oldest first, from its events in log order. A decision is open until
 * a later one names it in `changes`.
 */
export function taskDecisions(
  events: readonly DecisionEvent[],
): TaskDecision[] {
  const all: TaskDecision[] = [];
  for (const event of events) {
    if (event.type === "gate.answered") noteNamed(all, event);
    if (event.type === "output.accepted") noteRecorded(all, event);
  }
  return all;
}

/** The decisions no later one replaced. */
export const openDecisions = (all: readonly TaskDecision[]): TaskDecision[] =>
  all.filter((d) => d.changedBy === undefined);

/** One decision per line, as a prompt, a gate and `ofs show` list it. */
export function decisionLines(list: readonly TaskDecision[]): string[] {
  return list.map((d) => {
    const where = d.where === undefined ? "" : ` (${d.where})`;
    return `- \`${d.id}\`${where} ${d.unclear} Chosen: ${d.chosen} Alternative: ${d.alternative}`;
  });
}

/** A gate's question with the task's open decisions listed under it; unchanged when there is none. */
export function withOpenDecisions(
  prompt: string,
  known: readonly TaskDecision[],
): string {
  const open = openDecisions(known);
  if (open.length === 0) return prompt;
  return [
    prompt.trimEnd(),
    "",
    "Decisions the request did not settle, as the agents of this task made them. To have one changed, name its id in the text of an answer that sends the task back:",
    ...decisionLines(open),
  ].join("\n");
}
