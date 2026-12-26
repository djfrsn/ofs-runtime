/**
 * Diagnostic codes of the role a worker declares, `x-role` (docs/review.md). Part of the registry of
 * diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const ROLE_CODES = {
  "x-ofs/invalid-role": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A worker's `x-role` is not a role name (letters, digits, `-`, `_`), or `x-role` and `x-ofs.role` name different roles.",
    postExpansion: true,
  },
  "x-ofs/old-role": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "A worker's role has an old spelling: `x-ofs.role` for `x-role`, or the name `worker` for `implementer`. It means the same for one version, and the message says what to write.",
    postExpansion: true,
  },
  "x-ofs/review-without-role": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A review stage (`x-ofs.review`) is staffed by a worker that declares no role (`x-role`).",
    postExpansion: true,
  },
  "roles/partial": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "Some workers declare a role (`x-role`) and others do not; the others run on the adapter and model the factory files give them, not on a machine's role mapping. Mixing is allowed, so this is a warning.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
