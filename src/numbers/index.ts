/**
 * Numbers over the event log: pure functions of events (no store, no file system, no clock of
 * their own), so the control room (`ofs ui`) and a later CLI command compute the same values.
 * Definitions: docs/ui.md, "Numbers".
 *
 * Events are read loosely by their `type` string and payload fields, so a log with event types
 * or versions this module does not know is read, not rejected: unknown events are skipped.
 *
 * `facts.ts` folds what every view needs of a task (status, stage, rework, cost); `report.ts`
 * folds what the Metrics page needs on top of it (interventions, time to completion, failed checks
 * by name, permission denials by command, and the splits by worker, model or adapter);
 * `measure.ts` folds what the Measure view needs (a scorer's verdicts, what they
 * cost, and a benchmark run's cost against its pass rate); `visits.ts` folds one row
 * per stage visit of a task (who ran it, its checks, its cost); `sent-back.ts` counts how often a
 * task was sent back, for `facts.ts` and `spend.ts` alike; `agent-time.ts` reads how long a turn
 * took, for the two; `corrections.ts` reads the later corrections of the model a turn ran on;
 * `review-facts.ts` folds the reviews of a task, and `reviews.ts` says how well, how fast and at what
 * cost a factory's reviews work, those at high risk by `high-risk.ts`; `headlines.ts` gives three numbers of the last 30 days;
 * `worker-turns.ts` says what each worker's own turns were and cost; `places.ts` gives time, cost and
 * agent hours by the place the work ran at. A new number goes in one of
 * them, or in a file of its own re-exported here, never in the page.
 */
export * from "./facts.js";
export * from "./cost.js";
export * from "./agent-time.js";
export * from "./corrections.js";
export * from "./criteria.js";
export * from "./decisions.js";
export * from "./gates.js";
export * from "./hands.js";
export * from "./headlines.js";
export * from "./measure.js";
export * from "./places.js";
export * from "./plugin-measures.js";
export * from "./range.js";
export * from "./report.js";
export { finishedCount } from "./task-count.js";
export * from "./task-numbers.js";
export * from "./stages.js";
export * from "./stats.js";
export * from "./visits.js";
export * from "./spend.js";
export * from "./spend-report.js";
export * from "./worker-turns.js";
export * from "./review-definitions.js";
export * from "./review-facts.js";
export * from "./reviews.js";
export * from "./high-risk.js";
export * from "./task-count.js";
