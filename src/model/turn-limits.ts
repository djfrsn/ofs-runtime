/** The limits of one agent turn as a driver enforces them (`x-ofs.turn`, in milliseconds). */
export interface TurnLimits {
  stallMs: number;
  maxMs?: number;
  /**
   * Milliseconds since `since` that the turn must not be charged for: the time its task's
   * commands waited for the machine's work pool (D-work-pool-5). Absent: none.
   */
  paused?: (since: number) => number;
}
