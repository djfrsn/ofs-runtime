/** The answer of `GET /api/bench-estimate`: what earlier trials of a suite took and cost. */
import type { FactoryRefView } from "../api-types.js";

/** The earlier trials of one task under one configuration that ran, over every run of the suite. */
export interface BenchEstimateCell {
  configuration: string;
  task: string;
  /** How many trials ran: what the time is the mean of. */
  trials: number;
  /** The mean time of one trial's agent run; null when none of them recorded one. */
  durationMs: number | null;
  /** How many of the trials reported a cost: what the cost is the mean of. */
  costReported: number;
  /** The mean reported cost of one trial; null when no trial reported one. */
  costUsd: number | null;
}

export interface BenchEstimateResponse {
  factory: FactoryRefView;
  suite: string;
  /** How many earlier runs of the suite have a report that reads. */
  runs: number;
  /** One for each task and configuration that has a trial that ran; none is made up for the others. */
  cells: BenchEstimateCell[];
}
