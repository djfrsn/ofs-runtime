/**
 * Numbers over the event log: pure functions of events (no store, no file system, no clock of
 * their own), so the control room (`ofs ui`) and a later CLI command compute the same values.
 * Definitions: docs/ui.md, "Numbers".
 *
 * Events are read loosely by their `type` string and payload fields, so a log with event types
 * or versions this module does not know is read, not rejected: unknown events are skipped.
 *
 * Shape for later numbers (interventions, time to completion, failed checks by name, permission
 * denials by command, splits by worker, model or adapter): add a field to `TaskFacts` and one
 * `case` to `foldTaskFacts`, or a function over `NumbersEvent[]` in its own file re-exported here.
 */
export * from './facts.js';
export * from './cost.js';
export * from './gates.js';
export * from './range.js';
export * from './stages.js';
