/**
 * How many tasks of a factory the Tasks page lists in each state, for the factory's card in
 * `GET /api/overview`. Types only, as `api-types.ts`.
 */

/**
 * A task is in one of these at most, by the rule of the page's tabs: one that something holds is
 * held whatever else it is, and one a person landed is not among the failed. Two states share a tab
 * with another one: their tasks are named, so that a link can lead to exactly those.
 */
export interface ListedCounts {
  /**
   * They wait on a person: at a gate that is open, or for a merge a person must make. Those of
   * `blocked` are not among them.
   */
  waiting: string[];
  /** At a gate that is answered, until a runner takes them; under the same tab as `waiting`. */
  answered: string[];
  /** Those a runner has. */
  running: string[];
  /** Under way when their runner stopped, and nothing runs them now; under the same tab as `running`. */
  paused: string[];
  /**
   * They wait to run a step again, for the forge, the landing slot, a time or a usage limit, and no
   * slot is held for them. The page calls them Waiting and has a tab for them.
   */
  retrying: string[];
  /** Of those, what the ones that wait for a usage limit say, each line once: which limit, until when. */
  limits: string[];
  queued: number;
  /** At an open gate that opens only when their worker asks for a decision. */
  blocked: number;
  held: number;
  failed: number;
}
