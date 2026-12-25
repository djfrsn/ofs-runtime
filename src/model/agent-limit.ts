/**
 * That an agent refused a turn because its usage or rate limit is reached. A driver attaches it to
 * the error it throws (`limit`), so nothing above the harness layer reads an agent's words
 * (docs/harness.md, "Usage limits"). It is no fault of the turn: the task waits and goes on.
 */
export class AgentLimit {
  /** Which limit, in words that follow "has reached its": `weekly limit`, `usage limit`. */
  readonly what: string;
  /** Clock ms at which the agent said it takes turns again; undefined when it did not say. */
  readonly resetsAt: number | undefined;

  constructor(what: string, resetsAt?: number) {
    this.what = what;
    this.resetsAt = resetsAt;
  }
}

/** The limit an error carries, when a driver threw it for a turn the agent refused for one. */
export function agentLimitOf(error: unknown): AgentLimit | undefined {
  const limit =
    error instanceof Error && "limit" in error ? error.limit : undefined;
  return limit instanceof AgentLimit ? limit : undefined;
}
