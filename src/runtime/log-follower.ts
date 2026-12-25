import type { RegisteredFactory } from "../registry/config.js";

/** Something the loop of `ofs start` tells how far each factory's log has come, and never waits for. */
export interface LogFollower {
  /** How much of its work runs now; the loop is not drained while it is not 0. */
  readonly busy: number;
  look(factory: RegisteredFactory, lastSeq: number): void;
  /** Ends what runs. */
  end(): Promise<void>;
}

export const NO_FOLLOWER: LogFollower = {
  busy: 0,
  look: () => undefined,
  end: () => Promise.resolve(),
};
