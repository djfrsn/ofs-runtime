/**
 * Diagnostic codes of the states a factory names (`x-ofs.states`, docs/execution.md, "States of a
 * task"). Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const STATE_CODES = {
  "x-ofs/state-unknown-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A state of `x-ofs.states` names a stage the blueprint does not have.",
    postExpansion: true,
  },
  "x-ofs/state-ways": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A state of `x-ofs.states` names a stage with several ways out and not which of them say that its work is good, or names a way the stage does not have.",
    postExpansion: true,
  },
  "x-ofs/state-part-twice": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A stage or a mark is named twice in `x-ofs.states`, in two states or in one: each belongs to one state.",
    postExpansion: true,
  },
  "x-ofs/state-empty": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "A state of `x-ofs.states` names no stage and no mark.",
    postExpansion: true,
  },
  "x-ofs/state-name": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary: "Two states of `x-ofs.states` share a name.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
