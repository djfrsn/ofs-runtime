/**
 * Diagnostic codes of settings of a leaf stage's own turn: `x-ofs.readOnly`, a turn that may
 * not change files (docs/execution.md); the stage that proposes a task's criteria,
 * `x-ofs.proposeCriteria` (docs/review.md); the stage that proposes an improvement,
 * `x-ofs.proposeChange` (docs/improve.md); the stage that checks a merged change,
 * `x-ofs.checkMerged` (docs/review.md); and `x-ofs.decisions`, a turn whose outputs carry
 * the decisions the request did not settle. And the one code of every setting that was removed
 * (docs/removed.md). Part of the registry of diagnostic codes; see
 * `codes.ts`.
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
  "x-ofs/read-only-without-effect": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "`x-ofs.readOnly` next to `x-ofs.review` or `x-ofs.deliver`: such a stage's turn may not change files whatever the setting says, so it has no effect there.",
    postExpansion: true,
  },
  "x-ofs/removed-setting": {
    section: "x-ofs",
    by: "code",
    severity: "warning",
    summary:
      "A setting that was removed and does nothing now ([removed.md](removed.md)). It is accepted for one version.",
    postExpansion: true,
  },
  "x-ofs/decisions-misplaced": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.decisions` on a stage that holds nested stages, or next to `x-ofs.run`, `x-ofs.review` or `x-ofs.deliver`: only the turn of a leaf stage with outputs of its own can record decisions.",
  },
  "x-ofs/invalid-propose-criteria": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    postExpansion: true,
    summary:
      "`x-ofs.proposeCriteria` is not on exactly one leaf stage of the root scope that an agent works, in a factory that says `x-ofs.request.criteria: proposed` (and the other way round); or it names a gate the stage does not declare, a gate that is conditional (`when`, `x-ofs.openIf`) or has no `x-ofs.answers`; or `approve` lists an answer the gate does not allow.",
  },
  "x-ofs/invalid-propose-change": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    postExpansion: true,
    summary:
      "`x-ofs.proposeChange` is on more than one stage or on one that is not a leaf stage of the root scope an agent works; or the stage has `session: fresh`, another gate, a conditional gate, other `x-ofs.answers` than `approve`, `send-back`, `reject`, or edges that do not send `send-back` to itself and the rest to `end`; or another stage or the start leads to it.",
  },
  "x-ofs/invalid-check-merged": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    postExpansion: true,
    summary:
      "`x-ofs.checkMerged` is on more than one stage or on one that is not a leaf stage of the root scope an agent works; or the stage has a gate, another setting of `x-ofs` than `maxAttempts`, `maxVisits`, `turn`, `session` and `ui`, or other edges than one to `end`; or another stage or the start leads to it.",
  },
} as const satisfies Record<string, CodeInfo>;
