/**
 * Diagnostic codes of a gate's policy, `x-ofs.autonomy` (docs/autonomy.md). Part of the registry
 * of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const AUTONOMY_CODES = {
  "x-ofs/invalid-autonomy": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    postExpansion: true,
    summary:
      "`x-ofs.autonomy` names a `judge` that is not a scorer of the factory, whose labels are not exactly `no-person` and `person`, or that has no model; or it is on a gate that approves a proof plan or proposed criteria, where there is no change to judge, or on one that declares no `x-ofs.rework`, without which a person's answer cannot be compared with it.",
  },
} as const satisfies Record<string, CodeInfo>;
