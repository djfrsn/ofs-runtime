/**
 * `session.configured`: an agent session the driver opened or loaded for a turn, written when it
 * opens — before the turn's prompt is sent, in its own transaction, like `turn.started` — so a
 * turn that fails after the session opened still leaves what its agent reported for it. The
 * envelope carries the adapter, the model and the reasoning level the agent reported
 * (`reasoning`; absent: not reported), the payload which session it was (decision D-effort-1).
 * Information only: nothing is replayed or counted from it.
 */
import type { TurnKind } from "../model/types.js";

export interface SessionConfigPayloadMap {
  "session.configured": {
    /** The kind of the turn it was opened for: a `judge` session is not the task's work. */
    kind: TurnKind;
    sessionKey: string;
    /** The agent's session id. */
    sessionId: string;
    /**
     * `new`: `session/new`; `load`: a session of an earlier process, continued by `session/load`;
     * `reuse`: a session the driver kept, whose level the agent changed since the last record of
     * it (between turns), written before the next turn's prompt.
     */
    action: "new" | "load" | "reuse";
    /**
     * `false`: the session opened, but selecting its mode, model or reasoning level failed. A
     * failed new session fails the turn; a failed load may be followed by a fresh session for the
     * same turn, with its own event. The envelope then carries the model and level the agent last
     * gave, which may follow selections that succeeded before the one that failed; the level is
     * never `selected`. Absent: configured.
     */
    configured?: false;
  };
}
