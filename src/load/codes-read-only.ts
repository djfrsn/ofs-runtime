/**
 * Diagnostic codes of the stages whose turn may not change files: `x-ofs.readOnly`
 * (docs/execution.md), and the stage that proposes a task's criteria, `x-ofs.proposeCriteria`
 * (docs/review.md). Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const READ_ONLY_CODES = {
  "x-ofs/read-only-on-scope-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.readOnly` on a stage that holds nested stages: such a stage runs no turn of its own, so the setting would hold nothing back.",
  },
  "x-ofs/read-only-with-run": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.readOnly` next to `x-ofs.run`: a command stage runs no turn, and a command is the factory author's own.",
  },
  "x-ofs/invalid-propose-criteria": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    postExpansion: true,
    summary:
      "`x-ofs.proposeCriteria` is not on exactly one leaf stage of the root scope that an agent works, in a factory that says `x-ofs.request.criteria: proposed` (and the other way round); or it names a gate the stage does not declare, a gate that is conditional (`when`, `x-ofs.openIf`) or has no `x-ofs.answers`; or `approve` lists an answer the gate does not allow.",
  },
} as const satisfies Record<string, CodeInfo>;
