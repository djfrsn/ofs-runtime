/**
 * What a gate's answer in the log says, read in one way by every reader.
 *
 * Who gave it, in words: a gate is answered by a person (`by: "human"`) or by a named delegate of
 * one (`by: "delegate"` with the delegate's name, docs/cli.md). And the acceptance criteria in
 * force after it: an answer that sends the task back to work can replace the ones given with the
 * request (`ofs answer --criteria`). That reader is here and not in `criteria.ts` so that a
 * command that only reads the log loads no module more for it.
 */
import { z } from "zod";
import type { Actor } from "./actor.js";
import type { DelegatedFields } from "./event-payloads.js";
import type {
  CriterionOp,
  EventType,
  OfsEvent,
  TaskCriterion,
} from "./events.js";
import type { Approval } from "./run-to-types.js";

/** The `by` of a `gate.answered` event written by `ofs answer --as`. */
export const DELEGATE_BY = "delegate";

/** The `by` of a `gate.answered` that an earlier answer's target gave, and no person at that gate. */
export const APPROVAL_BY = "approval";

/**
 * `foreman-bot (delegate)` for a delegate's answer, and the plain `by` for anyone else. A record
 * that says `by: "delegate"` and names no delegate is left as it stands: the log is the truth,
 * and this function does not invent a name for one that was written without it.
 */
export function answererText(by: string, delegate?: string): string {
  if (by === APPROVAL_BY) return "an earlier approval";
  return delegate === undefined || delegate === ""
    ? by
    : `${delegate} (${DELEGATE_BY})`;
}

/**
 * `night (delegate) for alex` for a command a delegate gave (`ofs retry | reopen | cancel | resolve | say
 * --as`), and the plain `by` for anyone else's.
 */
export function doneByText(act: { by: string } & DelegatedFields): string {
  const who = answererText(act.by, act.delegate);
  return act.for === undefined ? who : `${who} for ${act.for}`;
}

/** The answerer of a pre-approvable gate that an approval given at another gate answered. */
export function approvalText(approval: Approval): string {
  return `the approval at gate ${approval.gate} (${approval.gateId})`;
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
  "criteria.proposed",
] as const satisfies readonly EventType[];

/**
 * Where a task's criteria come from when not from its request: the answer that replaced them (at
 * which gate, by whom and when), or the worker that proposed them.
 */
export interface CriteriaChange {
  /** The gate of the answer; absent for criteria in force as a worker proposed them. */
  gate?: string;
  /** Who answered, in words: `human`, or `foreman-bot (delegate)`; without a gate, who proposed. */
  by: string;
  /** Time of the event; absent when the events the reader was given carry none. */
  at?: string;
  /** Who proposed the list the answer approved, or that is in force as proposed. */
  proposedBy?: string;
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
  stage?: string;
  worker?: string;
  adapter?: string;
  model?: string;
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

/** A `criteria.proposed` event as a reader of any log takes it. */
const Proposed = z.object({
  criteria: Criteria,
  criteriaOps: Ops.optional().catch(undefined),
  role: z.string().optional(),
  gate: z.string().optional(),
  approve: z.array(z.string()).optional(),
  problem: z.string().optional(),
});

/** Criteria a worker proposed (`criteria.proposed`, docs/review.md): the list and who proposed it. */
export interface CriteriaProposal {
  criteria: TaskCriterion[];
  ops?: CriterionOp[];
  /** Who proposed, in words: `role foreman (claude-code/sonnet)`. */
  by: string;
  role?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  at?: string;
  stage?: string;
  /** The gate that approves the list and its approving answers; absent: in force as proposed. */
  gate?: string;
  approve?: string[];
  /** Why the list is empty: the worker returned no valid one. */
  problem?: string;
}

function proposal(event: CriteriaEvent): CriteriaProposal | undefined {
  if (event.type !== "criteria.proposed") return undefined;
  const { data } = Proposed.safeParse(event.payload);
  if (data === undefined) return undefined;
  const { criteria, criteriaOps: ops, role, ...said } = data;
  const { worker, adapter, model, stage, time: at } = event;
  const who = role === undefined ? `worker ${worker ?? "?"}` : `role ${role}`;
  const by = `${who} (${adapter ?? "?"}/${model ?? "?"})`;
  const out: CriteriaProposal = { criteria, by };
  if (ops !== undefined) out.ops = ops;
  if (said.approve !== undefined) out.approve = said.approve;
  const { gate, problem } = said;
  const more = { role, worker, adapter, model, stage, at, gate, problem };
  return Object.assign(out, definedOf(more));
}

/** The entries of `fields` that hold a value. */
function definedOf(fields: Record<string, string | undefined>): object {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );
}

/** A task's criteria after some events: those in force, and a proposal that waits at its gate. */
interface CriteriaTable {
  inForce: CriteriaInForce;
  /** The proposal no answer has approved yet; an answer at its gate changes this list. */
  waiting?: CriteriaProposal;
  /** The latest proposal, approved or not. */
  proposal?: CriteriaProposal;
}

function criteriaTable(events: readonly CriteriaEvent[]): CriteriaTable {
  const table: CriteriaTable = { inForce: { criteria: [] } };
  for (const event of events) {
    const offer = proposal(event);
    const answer = replacedCriteria(event);
    if (event.type === "task.created")
      table.inForce = {
        criteria: Created.safeParse(event.payload).data?.criteria ?? [],
      };
    else if (offer !== undefined) {
      table.proposal = offer;
      if (offer.gate !== undefined) table.waiting = offer;
      else delete table.waiting;
      if (offer.gate === undefined && offer.criteria.length > 0) {
        const change: CriteriaChange = { by: offer.by, proposedBy: offer.by };
        if (offer.at !== undefined) change.at = offer.at;
        table.inForce = { criteria: offer.criteria, change };
      }
      continue;
    } else if (answer !== undefined) {
      const by = table.waiting?.by;
      if (by !== undefined) answer.change.proposedBy = by;
      table.inForce = answer;
    } else continue;
    delete table.waiting;
  }
  return table;
}

/**
 * The latest proposal of criteria in `events`, and whether it still waits for an answer at its
 * gate; undefined for a task nothing was proposed for.
 */
export function criteriaProposal(
  events: readonly CriteriaEvent[],
): (CriteriaProposal & { waiting: boolean }) | undefined {
  const { proposal: latest, waiting } = criteriaTable(events);
  return latest && { ...latest, waiting: waiting !== undefined };
}

/**
 * The list an answer at a gate changes: the proposal that waits for approval, else the list in
 * force. For a task nothing was proposed for, the list in force.
 */
export function criteriaOnTable(
  events: readonly CriteriaEvent[],
): TaskCriterion[] {
  const { waiting, inForce } = criteriaTable(events);
  return (waiting ?? inForce).criteria;
}

/** The criteria an answer put in force; undefined for any other event. */
export function replacedCriteria(
  event: CriteriaEvent,
): Required<CriteriaInForce> | undefined {
  const found = replaced(event);
  return found && { criteria: found.criteria, change: found.change };
}

/**
 * The criteria in force after `events`: those of the last answer that replaced them or approved
 * a proposal, or of a proposal that needs no approval, else those given with the request. Empty
 * for a task without any, and while a proposal waits at its gate.
 */
export function criteriaInForce(
  events: readonly CriteriaEvent[],
): CriteriaInForce {
  return criteriaTable(events).inForce;
}

/**
 * The change in words: `changed at gate ship by human at 2026-03-09T09:12:00.000Z`, or, for a
 * proposal, `proposed by role foreman (claude-code/sonnet) and approved at gate criteria by human at ...`.
 */
export function criteriaChangeText(change: CriteriaChange): string {
  const at = change.at === undefined ? "" : ` at ${change.at}`;
  const answered = `at gate ${change.gate} by ${change.by}${at}`;
  if (change.proposedBy === undefined) return `changed ${answered}`;
  const proposed = `proposed by ${change.proposedBy}`;
  return change.gate === undefined
    ? `${proposed}${at}`
    : `${proposed} and approved ${answered}`;
}

/** One thing that happened to a criterion: when, and at which gate by whom when an answer did it. */
interface CriterionStep {
  /** `proposed` by a worker, `approved` at the proposal's gate; the others by an answer or a later proposal. */
  what: "added" | "changed" | "removed" | "proposed" | "approved";
  /** The text it was given by this step; absent for a removal. */
  text?: string;
  /** Time of the event; absent when the events the reader was given carry none. */
  at?: string;
  /** Who answered or proposed, in words; absent for a criterion given with the request. */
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
  what: "added" | "changed" | "removed";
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

/** Applies an event's `ops` to the history: an added item is new, the others change a live one. */
function applyOps(
  all: CriterionHistory[],
  ops: readonly CriterionOp[],
  step: Omit<CriterionStep, "what" | "text">,
  added: "added" | "proposed",
): void {
  const live = all.filter((c) => !c.removed);
  for (const op of ops) {
    const item = live.find((c) => c.id === op.id);
    if (op.op === "add") {
      const first: CriterionStep = { what: added, text: op.text, ...step };
      all.push({ id: op.id, text: op.text, removed: false, steps: [first] });
    } else if (item === undefined) continue;
    else if (op.op === "remove") {
      item.removed = true;
      item.steps.push({ what: "removed", ...step });
    } else {
      item.text = op.text;
      item.steps.push({ what: "changed", text: op.text, ...step });
    }
  }
}

/**
 * Every criterion the task has had, with what happened to it: given with the request or proposed
 * by a worker (`criteria.proposed`), then added, changed or removed by an answer at a gate
 * (`gate.answered` with `criteriaOps`) or by a later proposal. A proposed criterion that the
 * answer at the proposal's gate leaves as it is gets the step `approved`. Read from the same
 * event types as `criteriaInForce`, and nothing else is stored for it.
 *
 * An answer without `criteriaOps` (a log written before ids were kept), or whose ops do not
 * give its `criteria`, is read as a whole replacement: such a log gives `AC1` again to another
 * criterion, so the earlier `AC1` ends there as removed and the later one is an item of its own.
 */
export function criteriaHistory(
  events: readonly CriteriaEvent[],
): CriterionHistory[] {
  const all: CriterionHistory[] = [];
  /** The ids of a proposal that waits for an answer at its gate. */
  let waiting: string[] = [];
  for (const event of events) {
    const at = event.time === undefined ? {} : { at: event.time };
    const given =
      event.type === "task.created"
        ? (Created.safeParse(event.payload).data?.criteria ?? [])
        : [];
    applyOps(all, wholeReplacement([], given), at, "added");
    const change = proposal(event) ?? replaced(event);
    if (change !== undefined) waiting = applyChange(all, change, at, waiting);
  }
  return all;
}

/**
 * Applies a proposal or an answer that carries criteria to the history, and returns the ids
 * that wait for approval after it: those of a proposal with a gate, none after anything else.
 */
function applyChange(
  all: CriterionHistory[],
  change: CriteriaProposal | Replaced,
  at: { at?: string },
  waiting: readonly string[],
): string[] {
  const offer = "change" in change ? undefined : change;
  const answer = "change" in change ? change.change : undefined;
  const { by, gate } = answer ?? { by: offer?.by, gate: undefined };
  const step = { ...at, ...definedOf({ by, gate }) };
  const live = all.filter((c) => !c.removed);
  const ops =
    change.ops !== undefined && opsGive(live, change.ops, change.criteria)
      ? change.ops
      : wholeReplacement(live, change.criteria);
  applyOps(all, ops, step, answer === undefined ? "proposed" : "added");
  if (answer === undefined)
    return offer?.gate === undefined ? [] : change.criteria.map((c) => c.id);
  const touched = new Set(ops.map((op) => op.id));
  for (const c of all)
    if (!c.removed && waiting.includes(c.id) && !touched.has(c.id))
      c.steps.push({ what: "approved", ...step });
  return [];
}
