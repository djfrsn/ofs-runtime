/** The answer of `GET /api/bench-source` (`bench-source.ts`): the commits a run can be read from. */

export interface BenchSourceResponse {
  factory: string;
  /** What a run is read from when it names no branch: the factory as it is now. */
  present: {
    branch?: string;
    commit?: string;
    /** Why no run can be read from it. */
    problem?: string;
  };
  /** The branches of the factory's repository as last fetched, the newest commit first. */
  branches: Array<{ name: string; commit: string }>;
  /** Branches over the most that are listed. */
  more: number;
}
