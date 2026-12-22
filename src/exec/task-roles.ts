/**
 * The machine's roles as each running task sees them. They are read again before a step that can
 * start a turn or assign a review, so an edit of the machine config applies to the next turn of a
 * running task (docs/config.md). Kept per task: the events of a step name the model its own turn
 * ran on, also when another task of the factory read a newer config meanwhile.
 */
import type { EffectiveWorker } from "../model/types.js";
import type { ReviewPolicy } from "../review/policy.js";
import type { Phase } from "./position.js";

export interface MachineRoles {
  /** The factory's workers by id, with the harness this machine's roles give them. */
  workers: Record<string, EffectiveWorker>;
  /** The review policy under the same roles. */
  review: ReviewPolicy;
}

/** The phases whose step can start a turn or, on entering a review stage, assign the reviewer. */
const STARTS_A_TURN: ReadonlySet<Phase["kind"]> = new Set<Phase["kind"]>([
  "edges",
  "enter",
  "turn",
  "gates",
]);

export class TaskRoles {
  private readonly byTask = new Map<string, MachineRoles>();
  private readonly initial: MachineRoles;
  private readonly read: (() => MachineRoles) | undefined;

  constructor(initial: MachineRoles, read: (() => MachineRoles) | undefined) {
    this.initial = initial;
    this.read = read;
  }

  /** Reads the roles again for the task when a step of this phase can start a turn. */
  beforeStep(taskId: string, phase: Phase["kind"]): void {
    if (this.read === undefined) return;
    // The first step of a run reads them whatever it is: its events name the workers' models.
    if (!STARTS_A_TURN.has(phase) && this.byTask.has(taskId)) return;
    this.byTask.set(taskId, this.read());
  }

  of(taskId: string): MachineRoles {
    return this.byTask.get(taskId) ?? this.initial;
  }

  /** The roles of the task a run id belongs to (`<task id>/...`, `ids.ts`). */
  ofRun(runId: string): MachineRoles {
    return this.of(runId.split("/", 1)[0] ?? runId);
  }

  forget(taskId: string): void {
    this.byTask.delete(taskId);
  }
}
