/**
 * The turns of a visit for its conversation (`conversation.ts`), each with all of its calls: those
 * of everybody who worked in it, or of one of its workers.
 */
import type { LiveThought } from "../../../model/conversation.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import { callsOf, rangeOf, readPieces, type Turn } from "./visit-activity.js";
import type { TurnCallView, TurnView } from "./visit-types.js";

/** A turn with all of its calls, and while it runs its thoughts. */
export interface TurnListed {
  turn: TurnView;
  /** Whose it is, of a visit in which several worked: the worker's place among them, from 1. */
  worker: number | undefined;
  calls: TurnCallView[];
  thoughts: readonly LiveThought[];
}

/**
 * The conversations of a visit's workers in the order they began, as `workers` of the task's visit
 * lists them (`src/numbers/visits.ts`): a turn that only chose the way on makes nobody a worker.
 */
const conversationsIn = (turns: readonly Turn[]): string[] => [
  ...new Set(
    turns
      .filter(({ view }) => view.kind === "stage")
      .map(({ sessionKey }) => sessionKey),
  ),
];

const WORKER_PLACE = /^[1-9][0-9]{0,5}$/;

/**
 * The turns of a visit, or with `all` those of the task; with `worker`, a place among the workers of
 * the visit, only those of that worker.
 */
export function turnsOfRange(
  ctx: UiContext,
  taskId: string,
  n: string,
  worker: string | null,
) {
  if (worker !== null && (n === "all" || !WORKER_PLACE.test(worker)))
    throw new HttpError(
      400,
      "worker is the place of a worker among those of one visit, from 1",
    );
  const { store, task, after, end } = rangeOf(ctx, taskId, n);
  const all = readPieces(store, task.id, after, end).turns;
  const workers = n === "all" ? [] : conversationsIn(all);
  const asked = worker === null ? undefined : workers[Number(worker) - 1];
  if (worker !== null && asked === undefined)
    throw new HttpError(404, "the visit has no such worker");
  // Of a visit with one worker nothing says whose a turn is: there is nobody to tell apart.
  const placeOf = ({ sessionKey }: Turn) =>
    workers.length > 1 && workers.includes(sessionKey)
      ? workers.indexOf(sessionKey) + 1
      : undefined;
  const turns = all
    .filter(({ sessionKey }) => asked === undefined || sessionKey === asked)
    .map(
      (turn): TurnListed => ({
        turn: turn.view,
        worker: placeOf(turn),
        calls: callsOf(turn, 0, turn.calls.length),
        thoughts: turn.thoughts,
      }),
    );
  return { store, turns };
}
