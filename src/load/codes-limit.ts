/**
 * Diagnostic codes of the gate the runtime opens at a stage's visit limit
 * (`x-ofs.atVisitLimit`, docs/execution.md) and of the gate name it keeps for itself, and of
 * the bound of a wait that stands still (`x-ofs.run.retry.unchangedSeconds`) and the condition
 * on a loop that stands still (`workUnchanged` in an edge's `x-ofs.when`).
 * Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const LIMIT_CODES = {
  "x-ofs/run-retry-unchanged-not-positive": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.run.retry.unchangedSeconds` is not a whole number of seconds of at least 1.",
  },
  "x-ofs/at-visit-limit-gate-accept": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.atVisitLimit`: `gate: true` without an `accept` target, or an `accept` target beside `gate: false`. The gate offers the answer `accept`, so the forward edge it takes has to be named; naming it is enough to open the gate.",
  },
  "x-ofs/at-visit-limit-accept-unknown": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.atVisitLimit.accept` is neither `end` nor a stage of the limited stage's own scope: the runtime takes it as an edge of that scope.",
    postExpansion: true,
  },
  "x-ofs/at-visit-limit-accept-self": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.atVisitLimit.accept` is the limited stage itself: accepting would enter the stage that just reached its limit.",
    postExpansion: true,
  },
  "x-ofs/gate-name-reserved": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A gate named `visit-limit` or `run-to`: those names belong to the gates the runtime opens at a stage's visit limit and where a task has run as far as an answer said, and an edge condition could not tell the two apart.",
    postExpansion: true,
  },
  "x-ofs/when-work-unchanged": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`workUnchanged` in an edge's `x-ofs.when` is not `true`, stands without an `output` or beside a `gate` or an `of`, or is on an edge never reached because an edge before it takes the same value.",
  },
  "x-ofs/when-delivered": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An edge's `x-ofs.when` reads the output `delivered` of a stage that delivers and compares it with something other than `nothing`, the one value the runtime writes there: the edge could never be followed.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
