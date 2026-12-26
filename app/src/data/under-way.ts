/**
 * Whether a task that is under way is paused or waits, by the facts the server gives. The words of
 * each are in `doing.ts`.
 */
import type { StandingTask } from "./doing-facts.ts";

/**
 * Whether a task that was running has no runner now. Nothing records it: the server says of each
 * answer whether a runner is there.
 */
export const isPaused = ({
  status,
  holds = [],
  doing,
}: Pick<StandingTask, "status" | "holds" | "doing">) =>
  status === "running" && holds.length === 0 && doing?.kind === "offline";

/**
 * Whether a task that is under way waits before it runs its step again, and for whom: `person` where
 * somebody must merge its pull request, else `step` (the forge, the landing slot, a time). No slot is
 * held for it, so it counts and reads as waiting and never as running. The server counts by the same
 * rule (`waitOf` in `src/ui/server/api/doing.ts`).
 */
export function waitOf({
  status,
  doing,
}: Pick<StandingTask, "status" | "doing">): "person" | "step" | undefined {
  if (status !== "running" && status !== "waiting_retry") return undefined;
  if (doing?.kind === "merge") return "person";
  if (status === "waiting_retry") return "step";
  switch (doing?.kind) {
    case "land-wait":
    case "pull-checks":
      return "step";
    case "command":
      return doing.note === undefined ? undefined : "step";
    default:
      return undefined;
  }
}

/**
 * Whether a check or a command of the task waits for its share of the machine. It holds its slot, so
 * it counts as running, and its state is said in the words of the wait.
 */
export const waitsForMachine = ({
  status,
  doing,
}: Pick<StandingTask, "status" | "doing">) =>
  status === "running" && doing?.kind === "machine";
