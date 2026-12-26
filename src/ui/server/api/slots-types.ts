/** The answer of `GET /api/slots`: how many slots each factory of this machine has, and how many are in use. */
export interface SlotsResponse {
  /** The server's clock when it answered. */
  now: string;
  /** Empty while the machine's config is invalid. */
  factories: {
    id: string;
    name: string;
    /** Its slots in use: by tasks, trials and other work. */
    running: number;
    /** The most of its work that runs at once. */
    slots: number;
    /** The number is its own; else it is its part of `limits.parallelRuns`, which others share. */
    own: boolean;
    /** How many of its slots are kept for other work. Its number is at least one more. */
    reserved: number;
    /** The version of its queue, which a change of the number names. */
    version: number;
  }[];
  /**
   * How many may be in use on this machine at once: the shared number counts once, however many
   * factories share it. Absent while the machine's config is invalid.
   */
  total?: number;
}
