/**
 * Corrections of the model a turn ran on (`turn.corrected`, docs/events.md). The turn's own event
 * stays as it was recorded; a number that reads its model reads the correction when there is one.
 * Of several corrections of one turn the last stands.
 */
import type { NumbersEvent } from "./facts.js";
import { fieldsOf, textOf } from "./payload.js";

/** The event type that carries a correction. */
export const CORRECTION_TYPE = "turn.corrected";

/** The model each corrected turn ran on, by the id of its `turn.completed`. */
export type CorrectedModels = Map<string, string>;

/** The turn a correction names and the model it says; undefined for any other event. */
export function correctionOf(
  event: NumbersEvent,
): { turn: string; model: string } | undefined {
  if (event.type !== CORRECTION_TYPE) return undefined;
  const payload = fieldsOf(event.payload);
  const turn = textOf(payload["turn"]);
  const model = textOf(payload["model"]);
  if (turn === undefined || model === undefined || model === "")
    return undefined;
  return { turn, model };
}

/** The corrections among `events`, which must come in log order. */
export function correctedModels(
  events: readonly NumbersEvent[],
): CorrectedModels {
  const models: CorrectedModels = new Map();
  for (const event of events) {
    const correction = correctionOf(event);
    if (correction !== undefined) models.set(correction.turn, correction.model);
  }
  return models;
}

/** The event with the model its turn was corrected to; the event itself without a correction. */
export function asCorrected<T extends NumbersEvent>(
  event: T,
  models: CorrectedModels,
): T {
  const model =
    event.id === undefined || event.type !== "turn.completed"
      ? undefined
      : models.get(event.id);
  return model === undefined ? event : { ...event, model };
}
