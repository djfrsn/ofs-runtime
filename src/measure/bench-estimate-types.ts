/** The answer of `bench-estimate.ts`, which the control room reads too. */

/** What a configuration's trials that are left will take and cost. */
export interface ConfigurationEstimate {
  configuration: string;
  /** Trials that have not ended. */
  left: number;
  /** Earlier trials the numbers are the mean of; 0 for a configuration that never ran. */
  earlier: number;
  /** For all that are left; null when no earlier trial reported one. */
  costUsd: number | null;
  durationMs: number | null;
}

export interface BenchEstimate {
  configurations: ConfigurationEstimate[];
  /** The sum of the configurations that have a number; null when none has. */
  costUsd: number | null;
  /** Agent time, not the time on the clock: trials run side by side. */
  durationMs: number | null;
  /** The configurations with trials left and no known cost, which come on top of `costUsd`. */
  onTop: string[];
}
