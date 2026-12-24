/**
 * What a turn cost of a session whose agent reports one running total, read from the events of its
 * conversation in log order: which part of a recorded cost is the turn's own. One rule for the
 * runtime, which records a turn after a loaded session (`src/harness/turn-usage.ts`), and for the
 * spend report, which reads turns recorded before that was right (`src/numbers/spend.ts`).
 *
 * A turn recorded before `sessionCostUsd` existed holds only its `costUsd`. The first such turn of
 * a session, and the first after the session was loaded, was recorded with the whole total; every
 * other one with its share.
 */

interface SessionTotal {
  /** What the session's agent had reported after its last turn; absent while no turn told a cost. */
  usd?: number;
  /** The session was loaded, and no turn has told a cost since. */
  loaded: boolean;
}

/** The sessions of a task: which one each conversation is in, and the total of each. */
export interface SessionTotals {
  /** The session each conversation (`sessionKey`) is in; null where its agent named none. */
  current: Map<string, string | null>;
  /** The total of each session, by conversation and then by session id. */
  totals: Map<string, Map<string, SessionTotal>>;
}

export function emptySessionTotals(): SessionTotals {
  return { current: new Map(), totals: new Map() };
}

/** The total kept for a session of a conversation, made when there is none. */
function totalOf(
  sessions: SessionTotals,
  sessionKey: string,
  sessionId: string,
): SessionTotal {
  let ofKey = sessions.totals.get(sessionKey);
  if (ofKey === undefined) {
    ofKey = new Map();
    sessions.totals.set(sessionKey, ofKey);
  }
  let total = ofKey.get(sessionId);
  if (total === undefined) {
    total = { loaded: false };
    ofKey.set(sessionId, total);
  }
  return total;
}

/** A conversation is in `sessionId` from here on; `loaded`: the agent loaded it for that. */
export function enterSession(
  sessions: SessionTotals,
  sessionKey: string,
  sessionId: string | null,
  loaded: boolean,
): void {
  sessions.current.set(sessionKey, sessionId);
  if (sessionId !== null && loaded)
    totalOf(sessions, sessionKey, sessionId).loaded = true;
}

/** A turn's share of a cumulative cost: what it grew by, or the whole figure when it fell. */
export function shareOf(total: number, previous: number | undefined): number {
  return previous !== undefined && total >= previous ? total - previous : total;
}

/**
 * Takes the recorded cost of a conversation's next turn and gives the turn's own share of it: the
 * recorded cost itself, but for a turn that was recorded with its session's whole total.
 */
export function takeTurnCost(
  sessions: SessionTotals,
  sessionKey: string,
  costUsd: number,
  sessionCostUsd: number | undefined,
): number {
  const sessionId = sessions.current.get(sessionKey) ?? null;
  if (sessionId === null) return costUsd;
  const total = totalOf(sessions, sessionKey, sessionId);
  const whole = sessionCostUsd === undefined && total.loaded;
  const share = whole ? shareOf(costUsd, total.usd) : costUsd;
  total.usd = sessionCostUsd ?? (whole ? costUsd : (total.usd ?? 0) + costUsd);
  total.loaded = false;
  return share;
}
