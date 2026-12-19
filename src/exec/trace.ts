/**
 * The trace of a task is a view over its event log: see `log.ts`. `renderTrace` is the
 * deterministic, human-readable rendering (no timestamps, sequence numbers or ids) used for
 * snapshot tests and by `ofs show <task>`.
 */
export {
  normalizeEvents,
  readTaskLog,
  renderLogJsonl,
  renderLogText,
  renderTrace,
} from "./log.js";
