/**
 * The near match of each task in short: the one that waits for an answer, or the one a person
 * confirmed. Folded with the rest of a factory's index (`index-cache.ts`), so a list of thousands of
 * tasks reads no log. What an answer means is decided in `src/exec/resolution.ts`.
 */
import { byRuntime } from "../../../numbers/hand-acts.js";
import type { NumbersEvent } from "../../../numbers/index.js";
import { fieldsOf, numberOf, textOf } from "../../../numbers/payload.js";
import type { MatchView } from "./near-match-types.js";

export interface NearMatchFacts {
  waiting?: MatchView;
  confirmed?: MatchView;
}

type Payload = ReturnType<typeof fieldsOf>;

/** The commit and its share of a `found`; undefined for a record of another form. */
function matchIn(payload: Payload, at: string): MatchView | undefined {
  const repo = textOf(payload["repo"]);
  const commit = textOf(payload["commit"]);
  const matching = numberOf(payload["matching"]);
  const total = numberOf(payload["total"]);
  if (repo === undefined || commit === undefined) return undefined;
  if (matching === undefined || total === undefined) return undefined;
  const branch = textOf(payload["branch"]);
  const match: MatchView = { repo, commit, matching, total, at };
  if (branch !== undefined) match.branch = branch;
  return match;
}

/** Whether `payload` is of the commit of `match`, given by anyone but the runtime. */
const answers = (payload: Payload, match: MatchView | undefined) =>
  match !== undefined &&
  payload["commit"] === match.commit &&
  !byRuntime(payload);

/**
 * Folds one event. Returns whether it confirmed the near match that waited: a person's resolution
 * that names the same commit.
 */
export function foldNearMatch(
  all: Map<string, NearMatchFacts>,
  taskId: string,
  event: Pick<NumbersEvent, "type" | "payload" | "time">,
): boolean {
  const { type } = event;
  const payload = fieldsOf(event.payload);
  const waiting = all.get(taskId)?.waiting;
  if (type === "task.near_match" && payload["kind"] === "found") {
    const found = matchIn(payload, event.time);
    if (found !== undefined) all.set(taskId, { waiting: found });
    return false;
  }
  if (type === "task.near_match") {
    if (answers(payload, waiting)) all.delete(taskId);
    return false;
  }
  const left = type === "task.retried" || type === "task.reopened";
  if (type !== "task.resolved" && !left) return false;
  all.delete(taskId);
  if (left || waiting === undefined) return false;
  if (!answers(payload, waiting)) return false;
  all.set(taskId, { confirmed: waiting });
  return true;
}
