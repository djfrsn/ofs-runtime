/** Who made a change of the queue, as its history has it. */
export interface PlanActor {
  kind: string;
  ofTask?: boolean;
}

/** A change of the queue, as far as this reads what `ofs queue history --json` prints. */
export interface PlanChange {
  kind: string;
  actor?: PlanActor;
  diffs: { thing: string; field: string; old: unknown; new: unknown }[];
}

/** Every change of an entry, oldest first; undefined when the queue cannot be asked. */
export function historyOf(key: unknown): PlanChange[] | undefined;

/** Why the entry is nobody's word that its task may land unasked; undefined when it is. */
export function planProblem(
  history: readonly PlanChange[] | undefined,
  task: { key: unknown; id: string },
  isAccepted: (actor: PlanActor | undefined) => boolean,
): string | undefined;
