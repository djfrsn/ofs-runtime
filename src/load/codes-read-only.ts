/**
 * Diagnostic codes of two settings of a leaf stage's own turn (docs/execution.md):
 * `x-ofs.readOnly`, a turn that may not change files, and `x-ofs.decisions`, a turn whose
 * outputs carry the decisions the request did not settle. Part of the registry of diagnostic
 * codes; see `codes.ts`.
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
  "x-ofs/decisions-misplaced": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.decisions` on a stage that holds nested stages, or next to `x-ofs.run`, `x-ofs.review` or `x-ofs.deliver`: only the turn of a leaf stage with outputs of its own can record decisions.",
  },
} as const satisfies Record<string, CodeInfo>;
