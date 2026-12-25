/**
 * The machine's roles as each running task sees them. They are read again before a step that can
 * start a turn or assign a review, so an edit of the machine config applies to the next turn of a
 * running task (docs/config.md). Kept per task: the events of a step name the model its own turn
 * ran on, also when another task of the factory read a newer config meanwhile.
 */
import type { EffectiveWorker } from "../model/types.js";
import type { ReviewPolicy } from "../review/policy.js";
import type { AttendedRule, Passing } from "./attended.js";
import type { Phase } from "./position.js";

export interface MachineRoles {
  /** The factory's workers by id, with the harness this machine's roles give them. */
  workers: Record<string, EffectiveWorker>;
  /** The review policy under the same roles. */
  review: ReviewPolicy;
  /** The same for a task nobody attends; absent where every agent may work on one. */
  unattended?: UnattendedRoles;
}

/** The roles without the agents that are for attended work only (`attended.ts`). */
interface UnattendedRoles extends MachineRoles, AttendedRule {
  /** By worker id: who is passed over for the worker, and who takes its work. */
  passing: Readonly<Record<string, Passing>>;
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
  /** The entries of `byTask` that are of a task nobody attends. */
  private readonly unattended = new Map<string, UnattendedRoles>();
  private readonly isUnattended: (taskId: string) => boolean;

  constructor(
    initial: MachineRoles,
    read: (() => MachineRoles) | undefined,
    isUnattended: (taskId: string) => boolean,
  ) {
    this.initial = initial;
    this.read = read;
    this.isUnattended = isUnattended;
  }

  /** Reads the roles again for the task when a step of this phase can start a turn. */
  beforeStep(taskId: string, phase: Phase["kind"]): void {
    if (this.read === undefined) return;
    // The first step of a run reads them whatever it is: its events name the workers' models.
    if (!STARTS_A_TURN.has(phase) && this.byTask.has(taskId)) return;
    const roles = this.read();
    const { unattended } = roles;
    this.byTask.set(taskId, roles);
    this.unattended.delete(taskId);
    if (unattended === undefined || !this.isUnattended(taskId)) return;
    this.byTask.set(taskId, unattended);
    this.unattended.set(taskId, unattended);
  }

  /** The roles of a task nobody attends; undefined for any other, and where every agent may work on it. */
  unattendedOf(taskId: string): UnattendedRoles | undefined {
    return this.unattended.get(taskId);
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
    this.unattended.delete(taskId);
  }
}
