/**
 * The numbers of one task for the Metrics page (docs/ui.md, "Numbers"), folded from its events
 * in log order: the first of the two steps `report.ts` describes. `numbersReport` aggregates
 * these over a range and a split.
 */
import { deniedRequestClass, SCRATCH_HINT } from "../model/commands.js";
import { CORRECTION_TYPE, correctionOf } from "./corrections.js";
import { addTurnCost, emptyCost, type CostSum } from "./cost.js";
import {
  isTerminalStatus,
  TASK_STATUSES,
  type NumbersEvent,
  type TaskStatusName,
} from "./facts.js";
import { isPersonAction } from "./gates.js";
import {
  byRuntime,
  interventionKind,
  sameActTold,
  type HandKind,
  type MindKind,
} from "./hand-acts.js";
import { fieldsOf, numberOf, textOf, type PayloadFields } from "./payload.js";

/** Event types `foldTaskNumbers` reads. Readers may fetch only these. */
export const REPORT_EVENT_TYPES: readonly string[] = [
  "task.created",
  "qa.asked",
  "step.committed",
  "task.cancelled",
  "task.retried",
  "task.resolved",
  "task.intervened",
  "message.sent",
  "visit.counted",
  "turn.completed",
  CORRECTION_TYPE,
  "gate.opened",
  "gate.answered",
  "edge.chosen",
  "check.ran",
  "output.rejected",
  "output.accepted",
  "permission.decided",
];

/** How many example requests a denial group keeps, and how long each one may be. */
export const DENIAL_EXAMPLES = 3;
const DENIAL_EXAMPLE_CHARS = 300;

/** Refused requests of one class: how many, and up to `DENIAL_EXAMPLES` of them as they were asked. */
interface DenialGroup {
  count: number;
  /** The request as the log holds it (a command line, or a tool call's title), each cut at `DENIAL_EXAMPLE_CHARS`. */
  examples: string[];
  /** How many were refused for each reason; one from before the reason was recorded is in none. */
  reasons: Record<string, number>;
}

/** Everything the report needs of one task, folded from its events. */
export interface TaskNumbers {
  taskId: string;
  /** Time of `task.created`. */
  createdAt?: string;
  /** The automation that started the task; absent when a person or a command did. */
  automation?: string;
  /** Latest status in the log. */
  status?: TaskStatusName;
  /** Time of the event that set the current status; for a finished task, its last terminal event. */
  statusSince?: string;
  /** Cost over every agent turn of the task (judge turns included). */
  cost: CostSum;
  /** Highest visit number per stage. */
  visits: Record<string, number>;
  /** Gate answers, by whether a person gave them. */
  gateAnswers: { total: number; person: number; nonInteractive: number };
  /** Edges that followed a gate answer back to a stage already visited. */
  kickbacks: number;
  /**
   * Acceptance criteria: how many the request gave, how many are in force, how many answers at
   * a gate changed them, and how many single criteria those answers added, removed and changed.
   */
  criteria: {
    given: number;
    inForce: number;
    changingAnswers: number;
    added: number;
    removed: number;
    changed: number;
  };
  /**
   * Recorded decisions (`x-ofs.decisions`): how many the task's stages recorded, and how many of
   * them an answer at a gate named by id in its text.
   */
  decisions: { recorded: number; named: number };
  /** The ids of the task's recorded decisions, and whether an answer named each. */
  decisionIds: Record<string, boolean>;
  retries: number;
  cancels: number;
  /** Acts that only exist when something went wrong (`HAND_DEFINITIONS.hands`). */
  hands: number;
  /** The same acts by what each was; a kind there was none of is absent. */
  handKinds: Partial<Record<HandKind, number>>;
  /** Acts that may be a correction or a change of mind: never part of `hands`. */
  changesOfMind: number;
  mindKinds: Partial<Record<MindKind, number>>;
  /** `task.intervened` events of the kind `note`. */
  notes: number;
  /** Pushes (edits of the worktree included) and merges: how many were told, and noticed. */
  toldAndNoticed: Record<string, { told: number; noticed: number }>;
  /**
   * The task was resolved and not retried since: by a person (`ofs resolve`, 335) or by the
   * runtime (701). It stays counted as failed: the factory did not finish it.
   */
  resolved: boolean;
  /** The task checked the merged change of another one (`ofs qa check`, docs/review.md). */
  check?: true;
  /** `output.rejected` events: a stage result the runtime sent back. */
  rejectedOutputs: number;
  /** Checks that did not pass, by check name. */
  failedChecks: Record<string, number>;
  /**
   * Tool requests refused, by the **class** of the request (`model/commands.ts`, the rule the
   * improvement report groups by): the first simple command of the line, or the tool and whether
   * its target was inside the task's workspace. Each group keeps a few requests as they were
   * asked, as examples.
   */
  denials: Record<string, DenialGroup>;
  /**
   * Worker, adapter and model of the task's last stage turn; absent when the log records none. The
   * model is what the last correction of that turn says, when it has one.
   */
  worker?: string;
  adapter?: string;
  model?: string;
  /** The id of that turn's event, which a later correction names. */
  lastStageTurn?: string;
  /** How each gate of the task opened, by gate id: `completion`, `requested` or `limit`. */
  gateModes: Record<string, string>;
  /** How each gate opened last, by `<stage>/<gate>`: the name `edge.chosen` gives it. */
  namedGateModes: Record<string, string>;
}

export function emptyTaskNumbers(taskId: string): TaskNumbers {
  return {
    taskId,
    cost: emptyCost(),
    visits: {},
    gateAnswers: { total: 0, person: 0, nonInteractive: 0 },
    kickbacks: 0,
    criteria: {
      given: 0,
      inForce: 0,
      changingAnswers: 0,
      added: 0,
      removed: 0,
      changed: 0,
    },
    decisions: { recorded: 0, named: 0 },
    decisionIds: {},
    retries: 0,
    cancels: 0,
    hands: 0,
    handKinds: {},
    changesOfMind: 0,
    mindKinds: {},
    notes: 0,
    toldAndNoticed: {},
    resolved: false,
    rejectedOutputs: 0,
    failedChecks: {},
    denials: {},
    gateModes: {},
    namedGateModes: {},
  };
}

/** A string that is not empty. */
function text(value: unknown): string | undefined {
  const t = textOf(value);
  return t === "" ? undefined : t;
}

/** What `deniedRequestClass` reads of a refused request. */
type DeniedRequest = Parameters<typeof deniedRequestClass>[0];

function bump<K extends string>(
  counts: Partial<Record<K, number>>,
  key: K,
): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

function addHand(t: TaskNumbers, kind: HandKind): void {
  t.hands += 1;
  bump(t.handKinds, kind);
}

function addMind(t: TaskNumbers, kind: MindKind): void {
  t.changesOfMind += 1;
  bump(t.mindKinds, kind);
}

/**
 * Takes the worker, the adapter and the model of one stage turn, all three together: a field the
 * turn does not record is cleared, so the task is grouped under `not recorded` for that split
 * rather than under what some earlier turn happened to say.
 */
function setStageWho(t: TaskNumbers, event: NumbersEvent): void {
  for (const key of ["worker", "adapter", "model"] as const) {
    const value = event[key];
    if (value === undefined || value === "") delete t[key];
    else t[key] = value;
  }
  if (event.id === undefined) delete t.lastStageTurn;
  else t.lastStageTurn = event.id;
}

function setStatus(t: TaskNumbers, status: TaskStatusName, time: string): void {
  if (t.status === status) return;
  t.status = status;
  t.statusSince = time;
}

/**
 * What a reader can tell the fold about the task that the events themselves do not say.
 * `workspaceOf` gives every spelling of a task's workspace folder, so a refused tool call is
 * grouped by whether it aimed **inside** that folder or outside it. Without it the fold falls
 * back to reading `…/workspaces/<task-id>/…` out of the path, which a workspace reached through a
 * link, or a path of that shape somewhere else, would get wrong. The improvement report is given
 * the same function, so both group one request the same way (decision 190).
 */
export interface NumbersOptions {
  workspaceOf?: (taskId: string) => readonly string[];
}

/** How one type of event changes a task's numbers. */
type Fold = (
  t: TaskNumbers,
  event: NumbersEvent,
  payload: PayloadFields,
  options: NumbersOptions,
) => void;

/** `permission.decided` with the decision denied: one more refused request of its class. */
function foldDenial(
  t: TaskNumbers,
  payload: PayloadFields,
  options: NumbersOptions,
): void {
  if (payload["decision"] !== "denied") return;
  const command = text(payload["command"]);
  const tool = text(payload["tool"]);
  const toolKind = text(payload["toolKind"]);
  // One rule for the whole runtime: the class of the command, or the tool and where it aimed.
  // The workspace roots are the reader's to supply; the events do not carry them.
  const request: DeniedRequest = { taskId: t.taskId };
  if (command !== undefined) request.command = command;
  if (tool !== undefined) request.tool = tool;
  if (toolKind !== undefined) request.toolKind = toolKind;
  if (options.workspaceOf !== undefined)
    request.workspaceRoots = options.workspaceOf(t.taskId);
  const key = deniedRequestClass(request);
  const group = (t.denials[key] ??= { count: 0, examples: [], reasons: {} });
  group.count += 1;
  const reason = text(payload["reason"]);
  // The folder a refusal names is the task's own: the same reason in two tasks is one reason.
  const why = reason?.split(SCRATCH_HINT)[0];
  if (why !== undefined) bump(group.reasons, why);
  const asked = command ?? tool;
  if (asked !== undefined && group.examples.length < DENIAL_EXAMPLES)
    group.examples.push(asked.slice(0, DENIAL_EXAMPLE_CHARS));
}

/** `gate.answered`: who answered, and whether the runtime had opened the gate at a limit. */
function foldGateAnswer(t: TaskNumbers, payload: PayloadFields): void {
  // An approval at an earlier gate gave this answer: it was counted there, and nobody acted here.
  if (payload["approval"] !== undefined) return;
  t.gateAnswers.total += 1;
  if (isPersonAction(payload)) t.gateAnswers.person += 1;
  else t.gateAnswers.nonInteractive += 1;
  const gateId = text(payload["gateId"]);
  if (gateId !== undefined && t.gateModes[gateId] === "limit")
    addHand(t, "limit");
  foldCriteriaChange(t, payload);
  // A recorded decision the answer's text names by id, counted once per decision.
  for (const [id] of (text(payload["text"]) ?? "").matchAll(/\bD[1-9]\d*\b/g)) {
    if (t.decisionIds[id] !== false) continue;
    t.decisionIds[id] = true;
    t.decisions.named += 1;
  }
}

/** `output.accepted` of a stage that declares decisions: each entry of its list is one more. */
function foldDecisions(t: TaskNumbers, payload: PayloadFields): void {
  if (payload["decisions"] !== true) return;
  for (const entry of listOf(fieldsOf(payload["outputs"])["decisions"]) ?? []) {
    const id = text(fieldsOf(entry)["id"]);
    if (id === undefined || t.decisionIds[id] !== undefined) continue;
    t.decisionIds[id] = false;
    t.decisions.recorded += 1;
  }
}

/**
 * `edge.chosen` marked kickback: a change of mind when a gate the blueprint declares was answered
 * before it. A gate the worker asked for mid-work is named before the edge as well, but its answer
 * did not send the work back: the stage did, as a review does.
 */
function foldKickback(t: TaskNumbers, payload: PayloadFields): void {
  if (payload["kickback"] !== true) return;
  t.kickbacks += 1;
  const gates = listOf(payload["afterGates"]) ?? [];
  const requested = (gate: unknown) =>
    t.namedGateModes[textOf(gate) ?? ""] === "requested";
  // A log that names no gate still says that an answer sent the work back.
  if (gates.length === 0 || !gates.every(requested)) addMind(t, "rework");
}

/** The length of a payload field that is a list; undefined for any other value. */
function listOf(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

/**
 * An answer that carries criteria changed them. Its `criteriaOps` say what it did to single
 * criteria; an answer without them (a log written before they existed) replaced the whole list.
 */
function foldCriteriaChange(t: TaskNumbers, payload: PayloadFields): void {
  const criteria = listOf(payload["criteria"]);
  if (criteria === undefined) return;
  const counts = t.criteria;
  const ops = listOf(payload["criteriaOps"])?.map((op) => fieldsOf(op)["op"]);
  counts.changingAnswers += 1;
  counts.added += ops?.filter((op) => op === "add").length ?? criteria.length;
  counts.removed +=
    ops?.filter((op) => op === "remove").length ?? counts.inForce;
  counts.changed += ops?.filter((op) => op === "change").length ?? 0;
  counts.inForce = criteria.length;
}

/** The fold of each event type the numbers read; any other type changes nothing. */
const FOLDS = new Map<string, Fold>([
  [
    "task.created",
    (t, event, payload) => {
      t.createdAt = event.time;
      const given = listOf(payload["criteria"])?.length ?? 0;
      t.criteria.given = given;
      t.criteria.inForce = given;
      const automation = text(fieldsOf(payload["trigger"])["automation"]);
      if (automation !== undefined) t.automation = automation;
      setStatus(t, "queued", event.time);
    },
  ],
  ["qa.asked", (t) => Object.assign(t, { check: true })],
  [
    "step.committed",
    (t, event, payload) => {
      const status = TASK_STATUSES.find((s) => s === payload["status"]);
      if (status !== undefined) setStatus(t, status, event.time);
    },
  ],
  [
    "task.cancelled",
    (t, event, payload) => {
      t.cancels += 1;
      if (!byRuntime(payload)) addMind(t, "cancelled");
      setStatus(t, "cancelled", event.time);
    },
  ],
  [
    "task.retried",
    (t, event) => {
      t.retries += 1;
      addHand(t, "retried");
      // The end a person resolved is no longer the task's end (`exec/resolution.ts`).
      t.resolved = false;
      setStatus(t, "queued", event.time);
    },
  ],
  [
    "task.resolved",
    (t, _event, payload) => {
      t.resolved = true;
      if (!byRuntime(payload)) addHand(t, "resolved");
    },
  ],
  [
    "task.intervened",
    (t, _event, payload) => {
      const kind = interventionKind(payload);
      if (kind === "note") t.notes += 1;
      else if (kind !== undefined && !sameActTold(t.toldAndNoticed, payload))
        addHand(t, kind);
    },
  ],
  ["message.sent", (t) => addMind(t, "message")],
  [
    "visit.counted",
    (t, event, payload) => {
      const visit = numberOf(payload["visit"]);
      if (event.stage !== undefined && visit !== undefined)
        t.visits[event.stage] = Math.max(t.visits[event.stage] ?? 0, visit);
    },
  ],
  [
    "turn.completed",
    (t, event, payload) => {
      addTurnCost(t.cost, payload["usage"]);
      // The split follows the stage turns only: a judge's turn is written after the task
      // finished and says nothing about who did the work. All three fields come from that one
      // turn: a field it does not record is not recorded, not whatever an earlier turn said.
      if (payload["kind"] === "stage") setStageWho(t, event);
    },
  ],
  [
    CORRECTION_TYPE,
    (t, event) => {
      const correction = correctionOf(event);
      if (correction !== undefined && correction.turn === t.lastStageTurn)
        t.model = correction.model;
    },
  ],
  [
    "gate.opened",
    (t, event, payload) => {
      const mode = text(payload["mode"]);
      if (mode === undefined) return;
      const gateId = text(payload["gateId"]);
      if (gateId !== undefined) t.gateModes[gateId] = mode;
      const gate = text(payload["gate"]);
      if (event.stage !== undefined && gate !== undefined)
        t.namedGateModes[`${event.stage}/${gate}`] = mode;
    },
  ],
  ["gate.answered", (t, _event, payload) => foldGateAnswer(t, payload)],
  ["edge.chosen", (t, _event, payload) => foldKickback(t, payload)],
  [
    "check.ran",
    (t, _event, payload) => {
      if (payload["passed"] === false)
        bump(t.failedChecks, text(payload["name"]) ?? "unnamed check");
    },
  ],
  ["output.accepted", (t, _event, payload) => foldDecisions(t, payload)],
  [
    "output.rejected",
    (t) => {
      t.rejectedOutputs += 1;
    },
  ],
  [
    "permission.decided",
    (t, _event, payload, options) => foldDenial(t, payload, options),
  ],
]);

/** Folds one event into `t` (mutates and returns it). Events must come in log order. */
export function foldTaskNumbers(
  t: TaskNumbers,
  event: NumbersEvent,
  options: NumbersOptions = {},
): TaskNumbers {
  FOLDS.get(event.type)?.(t, event, fieldsOf(event.payload), options);
  return t;
}

/** The numbers of one task from its events. */
export function taskNumbers(
  taskId: string,
  events: readonly NumbersEvent[],
  options: NumbersOptions = {},
): TaskNumbers {
  const t = emptyTaskNumbers(taskId);
  for (const event of events) foldTaskNumbers(t, event, options);
  return t;
}

/**
 * How many of `tasks` have finished, whatever the range: the number an empty range reports, so a
 * reader knows whether to widen it or to run something.
 */
export function finishedCount(tasks: Iterable<TaskNumbers>): number {
  let n = 0;
  for (const t of tasks) if (terminalAt(t) !== undefined) n += 1;
  return n;
}

/** When the task finished, in ms, or undefined when it has not: the time of its last terminal event. */
export function terminalAt(
  t: Pick<TaskNumbers, "status" | "statusSince">,
): number | undefined {
  if (!isTerminalStatus(t.status) || t.statusSince === undefined)
    return undefined;
  const ms = Date.parse(t.statusSince);
  return Number.isNaN(ms) ? undefined : ms;
}
