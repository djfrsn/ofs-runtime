/**
 * `x-ofs.atVisitLimit`: a stage that reaches its visit limit opens a gate for a person instead of
 * failing the task (docs/execution.md). This module reads the setting, says in words what the
 * person sees at the gate, and turns the answer into what the runtime does next. No model turn is
 * made to open the gate: everything here is built from the task's own log and position.
 */
import { z } from "zod";
import { deliverSettings } from "../deliver/settings.js";
import { quoted } from "../deliver/sync-log.js";
import type { Json, Stage } from "../model/types.js";
import { ConfigError, gateCondition, gateSettings, xofs } from "./config.js";
import { onlyOnRequest } from "./edge-gate.js";
import { edgeCondition } from "./edge-when.js";
import type { EdgeChoice } from "./event-payloads.js";
import type { EventType, OfsEvent, PayloadMap, TextRef } from "./events.js";
import type { BlueprintIndex } from "./graph.js";
import type { Phase } from "./position.js";
import { roundEvents } from "./rounds.js";
import {
  VISIT_LIMIT_ANSWERS,
  VISIT_LIMIT_GATE,
  type PendingLimitEdge,
  type VisitLimitAnswer,
} from "./visit-limit-types.js";

/** Most characters of a delivery's report that the gate shows. */
const MAX_REPORTED = 4000;

/** A YAML mapping: not a list, a scalar or null (as `config.ts` reads one). */
const Mapping = z.record(z.string(), z.unknown());

/** `x-ofs.atVisitLimit` of a stage, as the executor reads it. */
export interface VisitLimitSettings {
  /** `true`: the gate opens instead of the task failing. `false` (the default): it fails. */
  gate: boolean;
  /** `x-ofs.atVisitLimit.accept`: the forward edge the answer `accept` takes. */
  accept?: string;
}

/** What the runtime does after the gate was answered. */
export type VisitLimitAction =
  | {
      kind: "edge";
      /** The stage, or `end`, the edge now goes to. */
      to: string;
      answer: VisitLimitAnswer;
      /** `again`: one more round, which the limited stage starts (`inExtraRound`). */
      again: boolean;
    }
  | { kind: "stop" };

/** The `n`th, in words: `1st`, `2nd`, `5th`. */
function ordinal(n: number): string {
  const s =
    n % 100 >= 11 && n % 100 <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

/**
 * `x-ofs.atVisitLimit` of a stage. An `accept` target without `gate` opens the gate
 * (D-options-small-1). `ofs validate` refuses a `gate: true` without an `accept`
 * target and an `accept` target the limited stage's scope does not hold; this reader still
 * refuses to guess at a value that reaches the executor.
 */
export function atVisitLimit(stage: Stage): VisitLimitSettings {
  const where = `stage ${stage.name}`;
  const value: Json | undefined = xofs(stage.ext, where)["atVisitLimit"];
  if (value === undefined || value === null) return { gate: false };
  const given = Mapping.safeParse(value);
  if (!given.success) {
    throw new ConfigError(
      `${where}: x-ofs.atVisitLimit must be a mapping of gate and accept`,
    );
  }
  const accept = z.string().min(1).safeParse(given.data["accept"]);
  const gate = z
    .boolean()
    .safeParse(given.data["gate"] ?? (accept.success ? true : undefined));
  if (!gate.success)
    throw new ConfigError(
      `${where}: x-ofs.atVisitLimit needs an accept target, or a gate that is a boolean`,
    );
  if (gate.data && !accept.success) {
    throw new ConfigError(
      `${where}: x-ofs.atVisitLimit.gate needs an accept target (a stage of the same scope, or end)`,
    );
  }
  return accept.success
    ? { gate: gate.data, accept: accept.data }
    : { gate: gate.data };
}

/** Which limit a stage reached, and the entry it was reached at. */
type LimitReached = Pick<
  PendingLimitEdge,
  "visit" | "towardLimit" | "maxVisits" | "maxTargetRounds"
>;

/** The visit limit of a stage, in the words the task fails with and the gate shows. */
export function visitLimitReason(
  stage: string,
  reached: LimitReached,
  afterGate = false,
): string {
  const { visit, towardLimit, maxVisits } = reached;
  const counted =
    towardLimit === undefined
      ? ""
      : `, which counts ${towardLimit}: the others were rounds the target caused or came before the task was opened again`;
  const limit =
    reached.maxTargetRounds === undefined
      ? `maxVisits ${maxVisits}${counted}`
      : `maxTargetRounds ${reached.maxTargetRounds}: its target moved again`;
  const reason = `stage ${stage} would be entered a ${ordinal(visit)} time (${limit})`;
  return afterGate ? `${reason} after the ${VISIT_LIMIT_GATE} gate` : reason;
}

/** Who or what chose the edge that was about to be taken, in one sentence for the person. */
function chosenBy(
  { from, options }: PendingLimitEdge,
  choice: EdgeChoice,
  worker: string,
): string {
  if (choice.how === "code")
    return `by the runtime: it is the only edge after ${from}`;
  if (choice.how === "model") {
    const reason = choice.reason === undefined ? "" : `: ${choice.reason}`;
    return `by ${worker}, edge ${choice.choice ?? "?"} of ${options.length}${reason}`;
  }
  const condition = choice.condition;
  if (condition === undefined)
    return "by the runtime: no condition of the edge list held, so the edge that carries none was taken";
  const read =
    condition.gate === undefined
      ? `the output ${condition.of}.${condition.output ?? "?"}`
      : `the answer to gate ${condition.of}/${condition.gate}`;
  const saw =
    condition.digest === undefined
      ? JSON.stringify(condition.value)
      : `sha256 ${condition.digest.slice(0, 12)} (${condition.length} characters)`;
  const same = condition.workUnchanged;
  const unchanged =
    same === undefined
      ? ""
      : `, and the work has not changed since visit ${same.visit}`;
  return `by the runtime: ${read} is ${saw}${unchanged}`;
}

/** The limit the stage reached, in the first sentence the person reads. */
function limitText(pending: PendingLimitEdge): string {
  const { to, visit, towardLimit, maxVisits, maxTargetRounds } = pending;
  const nth = `${pending.sentBack === undefined ? "the edge below" : "the return below"} would be its ${ordinal(visit)}`;
  if (maxTargetRounds !== undefined)
    return `Stage ${to} has reached the bound of rounds its target caused: the task may go back to it ${maxTargetRounds} time(s) because the target branch moved, and it moved again. The entry would be its ${ordinal(visit)}.`;
  const counted =
    towardLimit === undefined
      ? ""
      : ` The limit counts ${towardLimit} of them: the others were in rounds the target caused, or before the task was opened again.`;
  return `Stage ${to} has reached its visit limit: the task may enter it ${maxVisits} time(s), and ${nth}.${counted}`;
}

/** What was about to lead to the stage, and what is shown with the gate. */
function heldText(pending: PendingLimitEdge, worker: string): string[] {
  const { from, to, choice, sentBack } = pending;
  if (sentBack !== undefined) {
    const { files, fileCount } = sentBack;
    const more = (fileCount ?? 0) - (files?.length ?? 0);
    return [
      `The delivery at ${from} sent the task back to ${to}: ${sentBack.reason}.`,
      ...(files ?? []).map((file) => `- ${quoted(file)}`),
      ...(more > 0 ? [`- and ${more} more`] : []),
      "",
      "The end of what the delivery reported is shown with this gate.",
    ];
  }
  const by =
    choice === undefined ? "" : `, chosen ${chosenBy(pending, choice, worker)}`;
  return [
    `The edge that was about to be taken: ${from} -> ${to}${by}.`,
    "",
    `The outputs of ${from}, as they are in the task's log, are shown with this gate.`,
  ];
}

/** What the person is asked at the gate: the limit, the entry, and what each answer does. */
function visitLimitPrompt(pending: PendingLimitEdge, worker: string): string {
  const { to, from, maxVisits, maxTargetRounds, accept } = pending;
  const stays =
    maxTargetRounds === undefined
      ? `The limit stays ${maxVisits}`
      : `The bound stays ${maxTargetRounds}`;
  return [
    `${limitText(pending)} This gate was opened by the runtime, with no turn of any agent.`,
    "",
    ...heldText(pending, worker),
    "",
    "What each answer does:",
    ...(accept === undefined
      ? []
      : [
          `- accept: the task goes on as if ${from} had chosen the forward edge of ${to}, ${from} -> ${accept}.`,
        ]),
    `- again: one more round. ${to} is entered one more time, and until the task is back at ${to} or has left its loop, each other stage may be entered once past its own limit too. ${stays}, so reaching it again opens this gate again.`,
    "- stop: the task fails, with the reason it fails with when no gate is declared.",
    ...(accept === undefined
      ? [
          "",
          "The work cannot be accepted here: a delivery that failed, or a conflict with the target, has to be repaired.",
        ]
      : []),
  ].join("\n");
}

/** The `gate.opened` payload of the gate the runtime opens at a stage's visit limit. */
export function visitLimitGate(
  gateId: string,
  pending: PendingLimitEdge,
  worker: string,
  presented: string,
): PayloadMap["gate.opened"] {
  const answers = VISIT_LIMIT_ANSWERS.filter(
    (answer) => answer !== "accept" || pending.accept !== undefined,
  );
  return {
    gateId,
    gate: VISIT_LIMIT_GATE,
    mode: "limit",
    prompt: visitLimitPrompt(pending, worker),
    expectedOutputs: `One of ${answers.join(", ")}.`,
    answers,
    presented,
    visitLimit: pending,
  };
}

/** The wait at that gate, opened on stage `on` in its visit `visit`. */
export function visitLimitWait(
  opened: PayloadMap["gate.opened"],
  pending: PendingLimitEdge,
  at: { stage: string; visit: number; repair?: TextRef | undefined },
): Extract<Phase, { kind: "wait" }> {
  return {
    kind: "wait",
    gateId: opened.gateId,
    gate: VISIT_LIMIT_GATE,
    mode: "limit",
    attempt: 1,
    index: 0,
    requested: [],
    skip: [],
    limit: pending,
    ...at,
  };
}

/** The end of what a delivery reported, as the gate shows it: a check's output can be long. */
export function reportedEnd(details: string): string {
  return details.length > MAX_REPORTED
    ? `…${details.slice(-MAX_REPORTED)}`
    : details;
}

/**
 * What the answer asks the runtime to do. Undefined for a choice the gate does not declare, which
 * `answerGate` refuses: the executor then fails the task rather than guessing.
 */
export function visitLimitAction(
  pending: PendingLimitEdge,
  choice: string | undefined,
): VisitLimitAction | undefined {
  if (choice === "stop") return { kind: "stop" };
  if (choice === "accept" && pending.accept !== undefined)
    return { kind: "edge", to: pending.accept, answer: "accept", again: false };
  if (choice === "again")
    return { kind: "edge", to: pending.to, answer: "again", again: true };
  return undefined;
}

/** The edges of `stage` the task can take with none of the stage's own gates answered. */
function ungatedTargets(stage: Stage): string[] {
  const always = stage.gates.some(
    (gate) =>
      !onlyOnRequest(gate) &&
      gateCondition(gate) === undefined &&
      gateSettings(stage, gate).openIf === undefined,
  );
  if (always) return [];
  return stage.to.flatMap((edge) => {
    const condition = edgeCondition(edge);
    const answered =
      condition?.gate !== undefined &&
      (condition.of ?? stage.name) === stage.name;
    return answered ? [] : [edge.to];
  });
}

/** Every stage the task can go to from `stage`: by an edge, or by the return of its delivery. */
function everyTarget(stage: Stage): string[] {
  const where = `stage ${stage.name}`;
  const deliver = deliverSettings(xofs(stage.ext, where)["deliver"], where);
  const back = deliver?.rework === undefined ? [] : [deliver.rework];
  return [...stage.to.map((edge) => edge.to), ...back];
}

/**
 * Whether `name` is in the loop of `limited`: it is nested in that stage, or the edges lead from it
 * back there on a way that needs no gate answered and does not end the task. Only edges count: the
 * return of a failed delivery check (`x-ofs.deliver.rework`) is none. With `whole`, a way through
 * an answered gate and that return count too.
 */
export function inLoopOf(
  graph: BlueprintIndex,
  limited: string,
  name: string,
  whole = false,
): boolean {
  if (graph.pathTo(name).includes(limited)) return true;
  const targets = whole ? everyTarget : ungatedTargets;
  const entered = new Set<string>();
  const leaves = (stage: Stage): boolean =>
    targets(stage).some((target) => {
      if (target !== "end") return enters(target);
      // The end of a nested scope ends the stage that holds it.
      const holder = graph.pathTo(stage.name).at(-2);
      return holder !== undefined && leaves(graph.stage(holder));
    });
  const enters = (target: string): boolean => {
    if (target === limited) return true;
    if (entered.has(target)) return false;
    entered.add(target);
    const stage = graph.stage(target);
    if (stage.kind === "leaf") return leaves(stage);
    return stage.scope.start.some((edge) =>
      edge.to === "end" ? leaves(stage) : enters(edge.to),
    );
  };
  return enters(name);
}

/** The event types `extraRound` reads; `store.eventsOf` is given this list. */
export const ROUND_EVENTS = [
  "edge.chosen",
  "gate.opened",
  "gate.resumed",
  "stage.started",
  "task.reopened",
  "task.retried",
  "visit.limit",
] as const satisfies readonly EventType[];

/** What allowed one more round: `again` at the gate, or a retry of a task that failed at a limit. */
export type RoundBy = "again" | "retry";

/**
 * The round the last `again` or retry allowed, while the task has neither come back to its stage
 * nor left that stage's loop (`inLoopOf`). Read from the task's log and the blueprint's edges.
 */
interface Round {
  by: RoundBy;
  /** The stage the round was allowed for: the one that had reached its limit. */
  limited: string;
  /**
   * The loop holds every way back to that stage: a person said once more for the whole of it, and
   * the way that ended the task may be the return of a delivery.
   */
  whole: boolean;
  /** The stages entered since. */
  entered: Set<string>;
}

/** The round an event allows; `failedAt` is the stage whose limit the task last failed at. */
function roundFrom(
  event: OfsEvent,
  failedAt: string | undefined,
): Round | undefined {
  if (event.type === "task.retried")
    return failedAt === undefined
      ? undefined
      : { by: "retry", limited: failedAt, whole: true, entered: new Set() };
  if (event.type !== "edge.chosen" && event.type !== "gate.resumed")
    return undefined;
  const limit = event.payload.atVisitLimit;
  if (limit?.answer !== "again") return undefined;
  const whole = event.type === "gate.resumed";
  return { by: "again", limited: limit.stage, whole, entered: new Set() };
}

/** The round after `event`: over when the task is back at its stage or has left the loop. */
function goesOn(round: Round, event: OfsEvent, graph: BlueprintIndex): boolean {
  const { limited, entered, whole } = round;
  // The task came back to the limited stage, and its gate opened there.
  if (event.type === "gate.opened")
    return event.payload.visitLimit?.to !== limited;
  if (event.type !== "stage.started" || event.stage === undefined) return true;
  const back = event.stage === limited && entered.has(event.stage);
  if (back || !inLoopOf(graph, limited, event.stage, whole)) return false;
  entered.add(event.stage);
  return true;
}

function openRound(
  events: readonly OfsEvent[],
  graph: BlueprintIndex,
): Round | undefined {
  let round: Round | undefined;
  let failedAt: string | undefined;
  for (const event of roundEvents(events)) {
    if (event.type === "visit.limit") failedAt = event.stage;
    else if (event.type === "stage.started") failedAt = undefined;
    const allowed = roundFrom(event, failedAt);
    if (allowed !== undefined) round = allowed;
    else if (round !== undefined && !goesOn(round, event, graph))
      round = undefined;
  }
  return round;
}

/**
 * What lets the task enter `target`, a stage at its limit, once more: the last `again` or retry
 * allowed one more round, `target` is in the loop of the stage that was given for, the task has not
 * come back to that stage or left the loop since, and it has not entered `target` in this round
 * yet. A stage outside the loop is held to its limit, however often the task was in it.
 */
export function extraRound(
  events: readonly OfsEvent[],
  target: string,
  graph: BlueprintIndex,
): RoundBy | undefined {
  const round = openRound(events, graph);
  if (round === undefined || round.entered.has(target)) return undefined;
  return inLoopOf(graph, round.limited, target, round.whole)
    ? round.by
    : undefined;
}
