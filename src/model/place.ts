/**
 * The place a turn or a command of a task ran at: a short name of the machine its process was on
 * (docs/events.md). Today there is one, this machine. An event written before the field existed
 * has no place, and is read as `local`.
 */
export const LOCAL_PLACE = "local";

/** The place an event's payload names; `local` when it names none. */
export const placeOf = (payload: { place?: string | undefined }): string =>
  payload.place ?? LOCAL_PLACE;

/** What tells the turns of one task apart, in `turn.started` and in `turn.completed` alike. */
interface TurnFields {
  sessionKey?: string | undefined;
  attempt?: number | undefined;
  place?: string | undefined;
}

const turnKey = ({ sessionKey, attempt }: TurnFields) =>
  JSON.stringify([sessionKey, attempt]);

/**
 * The places of one task's turns. Only `turn.started` carries the place, so a turn that returned
 * has the place of the last start with its conversation and attempt. The turn that writes a
 * title has no start and reads as `local`, where the runtime asks it.
 */
export class TurnPlaces {
  private readonly started = new Map<string, string>();

  /** Takes the payload of a `turn.started`. */
  start(payload: TurnFields): void {
    this.started.set(turnKey(payload), placeOf(payload));
  }

  /** The place of the turn whose `turn.completed` has this payload. */
  of(payload: TurnFields): string {
    return this.started.get(turnKey(payload)) ?? LOCAL_PLACE;
  }
}
