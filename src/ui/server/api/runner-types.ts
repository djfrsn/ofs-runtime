/** The answer of `GET /api/runner`: the runner of this machine, for the page that starts and stops it. */
export interface RunnerResponse {
  /** The server's clock when it answered. */
  now: string;
  /** The name of the folder that is the runtime's home (`.ofs`), and never where it is. */
  home: string;
  /** Whether a runner holds this home's lock and its heartbeat is fresh. */
  alive: boolean;
  /** Its process, and since when it runs; absent without a live one. */
  pid?: number;
  startedAt?: string;
  /**
   * What a live runner was asked: `after-steps` to end after the steps that run (`ofs stop`),
   * `now` to quit at once (`ofs stop --now`). Absent when nothing was asked of it.
   */
  stopping?: "after-steps" | "now";
  /** The tasks it runs now: the run slots its process holds, and those of a runner that hands over to it. */
  running: number;
  /**
   * When the newest event of those tasks was written; absent while it runs none. A
   * benchmark's trial counts in `running` and not here. The calls of a turn
   * are written when the turn ends, so during a long turn this is when the turn began.
   */
  lastActivity?: string;
  /** How many tasks may run at once (`limits.parallelRuns`, or less by the factories' own numbers); absent while the machine's config is invalid. */
  limit?: number;
  /**
   * True when the live runner is the one that serves this control room (`ofs start --serve`): the
   * server's process ends when that runner has stopped, and the page with it.
   */
  serves: boolean;
}
