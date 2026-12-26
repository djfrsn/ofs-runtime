/**
 * The answer of `GET /api/improve/change/<task>` (`improve-change.ts`): one proposal that is a task
 * (docs/improve.md), with every version of it, what was answered, and the task that makes its
 * change.
 */
import type { ChangeKind } from "../../../exec/events/improvement.js";
import type {
  ImproveProposalRowView,
  TaskCalledView,
  TaskStartView,
} from "../api-types.js";

interface ImproveVersionView {
  at: string;
  kind: ChangeKind;
  title: string;
  finding: string;
  /** What is asked for, as the agent proposed it; absent when nothing is. */
  request?: string;
}

/** One of the problems the agent was given; what its task is called, while the factory's state has it. */
export interface ImproveCaseView extends Partial<TaskCalledView> {
  eventId: string;
  taskId: string;
  /** What went wrong, in the runtime's words. */
  what: string;
  /** Whether the agent says that this case shows what it found. */
  shows: boolean;
}

export interface ImproveAnswerView {
  at: string;
  /** `human`, or the name of the person where one was recorded. */
  by: string;
  channel: string;
  /** `approve`, `send-back` or `reject`. */
  choice: string;
  /** The note or the reason. */
  text?: string;
}

/** The task that makes the change, or that proposes it. */
export interface ImproveTaskView extends TaskCalledView {
  id: string;
  status: string;
  stage?: string;
  createdAt: string;
}

export interface ImproveChangeResponse {
  now: string;
  factory: { id: string; name: string };
  proposal: ImproveProposalRowView;
  problem: string;
  by: string;
  channel: string;
  interactive: boolean;
  /** The automation that started it by itself, where one did: a loop. */
  automation?: string;
  /** How the task that proposes was started, as the lists of tasks have it. */
  startedBy?: TaskStartView;
  /** The task that proposes. */
  task: ImproveTaskView;
  /** Oldest first. */
  versions: ImproveVersionView[];
  answers: ImproveAnswerView[];
  cases: ImproveCaseView[];
  /** How many of its signals are in no case here: grades of a scorer that is not validated now. */
  hiddenSignals: number;
  /** The gate that waits for the answer. */
  gateId?: string;
  /** The request as a person approved it, and whether they had changed it. */
  approved?: { at: string; request: string; changed: boolean };
  /** The task that makes the change, and the gate it waits at. */
  change?: ImproveTaskView & { gateId?: string };
}
