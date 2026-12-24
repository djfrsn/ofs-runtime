/** What one event says of a hand (`hands.ts` has the numbers, `task-numbers.ts` the fold). */
import { actorIn } from "../exec/actor.js";
import { INTERVENTION_KINDS } from "../exec/event-payloads.js";
import { mappingOf, textOf, type PayloadFields } from "./payload.js";

/** Whether the runtime itself did it (`task.resolved`, `task.cancelled`), and nobody else. */
export function byRuntime(payload: PayloadFields): boolean {
  return (
    textOf(payload["by"]) === "runtime" ||
    actorIn(payload["actor"])?.kind === "runtime"
  );
}

/**
 * What a `task.intervened` counts as: a note, a hand, or, for a kind this version does not know,
 * nothing.
 */
export function interventionCount(
  payload: PayloadFields,
): "hands" | "notes" | undefined {
  const kind = INTERVENTION_KINDS.find((one) => one === payload["kind"]);
  if (kind === undefined) return undefined;
  return kind === "note" ? "notes" : "hands";
}

/**
 * Whether an act is one the task's numbers hold already, told by one side and noticed by the
 * other (`toldAndNoticed`, which it counts into). A note names no commit, so each act the runtime
 * noticed is taken for one that was told of the same kind, in whichever order the two came: of a
 * kind there are as many acts as the longer of the two lists has. Commits made in the worktree
 * are noticed as a `push` and may be told as `worktree`, so those two are one kind here.
 */
export function sameActTold(
  acts: Record<string, { told: number; noticed: number }>,
  payload: PayloadFields,
): boolean {
  const told = textOf(payload["kind"]);
  const kind = told === "worktree" ? "push" : told;
  if (kind !== "push" && kind !== "merge") return false;
  const count = (acts[kind] ??= { told: 0, noticed: 0 });
  const seen = mappingOf(payload["noticed"]) !== undefined;
  count[seen ? "noticed" : "told"] += 1;
  return seen ? count.noticed <= count.told : count.told <= count.noticed;
}
