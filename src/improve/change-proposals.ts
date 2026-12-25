/**
 * The proposals of a factory that are stages of tasks (docs/improve.md), read back from the log: a
 * task that was asked for one, each version it proposed, what a person answered, and how the task
 * that makes the change stands. Writes nothing. The proposals older factories hold as files are
 * read by `records.ts`.
 */
import type { ImprovementPayloadMap } from "../exec/events/improvement.js";
import type { EventOf, PayloadMap } from "../exec/events.js";
import { landedOf } from "../exec/landed.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import type { ChangeState } from "./change-state.js";

/** The states in which the proposal's evidence is not counted again. */
const USED: ReadonlySet<ChangeState> = new Set<ChangeState>([
  "rejected",
  "nothing",
  "done",
  "merged",
  "completed",
]);

/** The states in which nobody has to propose for the same problems again yet. */
const OPEN: ReadonlySet<ChangeState> = new Set<ChangeState>([
  "proposing",
  "waiting",
  "sent-back",
  "in-flight",
  "at-gate",
]);

type Asked = ImprovementPayloadMap["improvement.asked"];

interface ProposalVersion
  extends Omit<ImprovementPayloadMap["improvement.proposed"], "gate"> {
  at: string;
}

/** An answer to the proposal; `by` is `human` for a person. */
export interface ProposalAnswer
  extends Pick<
    PayloadMap["gate.answered"],
    "gateId" | "choice" | "text" | "by" | "channel" | "actor"
  > {
  at: string;
}

export interface ChangeProposal {
  /** The id of the proposing task. */
  id: string;
  state: ChangeState;
  createdAt: string;
  asked: Asked;
  /** Oldest first; the last one counts. */
  versions: ProposalVersion[];
  answers: ProposalAnswer[];
  /**
   * The gate that waits for the answer. Absent in state `waiting` when the task waits at another
   * gate, such as that of its visit limit, which takes other answers.
   */
  gateId?: string;
  approved?: Omit<ImprovementPayloadMap["improvement.approved"], "gateId"> & {
    at: string;
  };
  /** The task that makes the change, and the stage whose gate it waits at. */
  change?: { task: TaskRecord; gate?: Pick<GateRecord, "id" | "stage"> };
  task: TaskRecord;
}

const TYPES = [
  "improvement.asked",
  "improvement.proposed",
  "improvement.approved",
  "gate.answered",
] as const;

function changeState(
  store: Store,
  { task, gate }: NonNullable<ChangeProposal["change"]>,
): ChangeState {
  if (landedOf(store, task) !== undefined) return "merged";
  if (task.status === "completed") return "completed";
  if (TERMINAL_STATUSES.includes(task.status)) return "ended";
  return gate === undefined ? "in-flight" : "at-gate";
}

function stateOf(
  store: Store,
  proposal: Omit<ChangeProposal, "state">,
  waits: boolean,
): ChangeState {
  const { change, versions, answers, task } = proposal;
  if (change !== undefined) return changeState(store, change);
  if (waits) return "waiting";
  const last = versions.at(-1);
  if (last?.kind === "nothing") return "nothing";
  const answer = answers.at(-1)?.choice;
  if (answer === "reject") return "rejected";
  if (answer === "approve") return "done";
  if (TERMINAL_STATUSES.includes(task.status)) return "ended";
  return last === undefined ? "proposing" : "sent-back";
}

const versionOf = ({
  time,
  payload,
}: EventOf<"improvement.proposed">): ProposalVersion => {
  const { gate: _gate, ...version } = payload;
  return { at: time, ...version };
};

const answerOf = ({
  time,
  payload,
}: EventOf<"gate.answered">): ProposalAnswer => {
  const { gateId, by, channel, choice, text, actor } = payload;
  const answer: ProposalAnswer = { at: time, gateId, by, channel };
  if (choice !== undefined) answer.choice = choice;
  if (text !== undefined) answer.text = text;
  if (actor !== undefined) answer.actor = actor;
  return answer;
};

/** The proposal a task is; undefined for a task that was not asked for one. */
export function changeProposal(
  store: Store,
  taskId: string,
): ChangeProposal | undefined {
  const task = store.getTask(taskId);
  const events = store.eventsOf(taskId, TYPES);
  const asked = events.find((e) => e.type === "improvement.asked");
  if (task === undefined || asked?.type !== "improvement.asked")
    return undefined;
  const proposal: Omit<ChangeProposal, "state"> = {
    id: taskId,
    createdAt: asked.time,
    asked: asked.payload,
    versions: events.flatMap((e) =>
      e.type === "improvement.proposed" ? [versionOf(e)] : [],
    ),
    answers: events.flatMap((e) =>
      e.type === "gate.answered" ? [answerOf(e)] : [],
    ),
    task,
  };
  // An open gate of a task that was cancelled waits for nobody.
  const waits = TERMINAL_STATUSES.includes(task.status)
    ? undefined
    : store.listGates({ taskId, status: "open" }).at(-1);
  const proposed = events.findLast((e) => e.type === "improvement.proposed");
  if (
    proposed?.type === "improvement.proposed" &&
    waits !== undefined &&
    waits.gate === proposed.payload.gate
  )
    proposal.gateId = waits.id;
  const approved = events.findLast((e) => e.type === "improvement.approved");
  if (approved?.type === "improvement.approved") {
    const { gateId: _gate, ...rest } = approved.payload;
    proposal.approved = { at: approved.time, ...rest };
    const change = store.getTask(rest.task);
    if (change !== undefined) {
      proposal.change = { task: change };
      const gate = store.listGates({ taskId: rest.task, status: "open" }).at(0);
      if (gate !== undefined)
        proposal.change.gate = { id: gate.id, stage: gate.stage };
    }
  }
  return { ...proposal, state: stateOf(store, proposal, waits !== undefined) };
}

/** Every proposal of the factory that is a task, oldest first. */
export function changeProposals(store: Store): ChangeProposal[] {
  return store
    .factoryEventsOf(["improvement.asked"])
    .flatMap((e) => changeProposal(store, e.taskId) ?? []);
}

/** Whether somebody still works on or answers the proposal, or its change is on its way. */
export const isOpenChange = ({ state }: ChangeProposal): boolean =>
  OPEN.has(state);

/** The events whose problems a proposal has dealt with: they are not counted again. */
export function usedByChanges(proposals: readonly ChangeProposal[]): string[] {
  return proposals
    .filter(({ state }) => USED.has(state))
    .flatMap(({ asked }) => asked.evidence);
}

/** Whether the proposal was made on this group, or on one that shares its events. */
export function isAbout(
  { asked }: ChangeProposal,
  group: { id: string; eventIds: readonly string[] },
): boolean {
  if (asked.group === group.id) return true;
  const own = new Set(asked.evidence);
  return group.eventIds.some((id) => own.has(id));
}
