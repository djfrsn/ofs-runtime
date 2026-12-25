/**
 * Why a driver cut a turn. A driver attaches it to the error it throws (`cut`); the executor
 * logs its fields in the `error` event, so a later reader can say which limit cut the turn
 * without reading the message (docs/events.md).
 */
export class TurnCut {
  /** Which limit cut the turn: the stall limit, or the optional hard limit on wall time. */
  readonly limit: "stall" | "max";
  readonly limitSeconds: number;
  /** ISO time of the last thing the agent sent in the turn; the turn's start when it sent nothing. */
  readonly lastActivityAt: string;
  /** What that was, without its content (`tool call …`, `message text`, …); absent when the agent sent nothing. */
  readonly lastActivity: string | undefined;

  constructor(
    limit: "stall" | "max",
    limitSeconds: number,
    lastActivityAt: string,
    lastActivity?: string,
  ) {
    this.limit = limit;
    this.limitSeconds = limitSeconds;
    this.lastActivityAt = lastActivityAt;
    this.lastActivity = lastActivity;
  }
}

/** The cut an error carries, when a driver threw it for a turn it cut. */
export function turnCutOf(error: Error): TurnCut | undefined {
  const cut = "cut" in error ? error.cut : undefined;
  return cut instanceof TurnCut ? cut : undefined;
}
