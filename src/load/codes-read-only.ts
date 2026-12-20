/**
 * Diagnostic codes of `x-ofs.readOnly`, a leaf stage whose turn may not change files
 * (docs/execution.md). Part of the registry of diagnostic codes; see `codes.ts`.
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
} as const satisfies Record<string, CodeInfo>;
