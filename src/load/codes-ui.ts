/**
 * Diagnostic codes of `x-ofs.ui`, the icon and the tint a factory's author chooses for a stage or
 * a gate of the control room's Blueprint (docs/architecture.md). Part of the registry of
 * diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const UI_CODES = {
  "x-ofs/unknown-icon": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "`x-ofs.ui.icon` names an icon the control room does not have. The stage or gate is drawn with the icon it would have without the key; nothing a task does changes.",
  },
  "x-ofs/unknown-tint": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "`x-ofs.ui.tint` names a tint the control room does not have. The stage or gate is drawn with the tint it would have without the key.",
  },
} as const satisfies Record<string, CodeInfo>;
