/** The answer of `GET /api/slots`: how many slots each factory of this machine has, and how many are in use. */
export interface SlotsResponse {
  /** The server's clock when it answered. */
  now: string;
  /** Those whose queue can be read; empty while the machine's config is invalid. */
  factories: {
    id: string;
    name: string;
    /** Its slots in use: by tasks, trials and other work. */
    running: number;
    /** The most of its work that runs at once; 0 when the others' own numbers leave it none. */
    slots: number;
    /** The number is its own; else it is its part of what those leave of `limits.parallelRuns`, which others share. */
    own: boolean;
    /** How many of its slots are kept for other work. Its number is at least one more. */
    reserved: number;
    /** The version of its queue, which a change of the number names. */
    version: number;
  }[];
  /** The factories whose queue cannot be read; absent when there is none. */
  unreadable?: { id: string; name: string }[];
  /**
   * How many may be in use on this machine at once: `limits.parallelRuns`, or less when every
   * factory has a number of its own and those are less together. Absent while the machine's config is invalid.
   */
  total?: number;
}
