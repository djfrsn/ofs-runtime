/** A message into a turn that is running (docs/harness.md, "A message during a turn"). */

/**
 * Hands the running turn a message; false: the agent did not take it. Resolves before the turn
 * does, never rejects. Whether the agent read one it took is known at the turn's end (`Steered`).
 */
export type Steer = (text: string) => Promise<boolean>;

/** What a turn's result says of the messages the agent took. */
export interface Steered {
  /** How many of them, counted from the last, the agent did not go on to read; absent for none. */
  unreadMessages?: number;
}
