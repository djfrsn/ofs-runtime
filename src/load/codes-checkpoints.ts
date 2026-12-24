/**
 * Diagnostic codes of running to a checkpoint (`x-ofs.checkpoints` and a gate's
 * `x-ofs.preApprovable`, docs/execution.md), and of the answers that cancel a task (a gate's
 * `x-ofs.cancel`). Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const CHECKPOINT_CODES = {
  "gate/cancel-answer": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A gate's `x-ofs.cancel` names an answer it does not declare, or one its `x-ofs.rework` names too.",
    postExpansion: true,
  },
  "x-ofs/checkpoint-unknown-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "An entry of `x-ofs.checkpoints` names a stage the blueprint does not have.",
    postExpansion: true,
  },
  "x-ofs/checkpoint-name": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "Two entries of `x-ofs.checkpoints` share a name, or one is named `next` or `pull-request`: those are targets every factory has.",
    postExpansion: true,
  },
  "gate/pre-approvable-answer": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.preApprovable` of a gate is not one of the gate's `x-ofs.answers`, or is one of its `x-ofs.rework`: it is the answer an earlier approval gives there, and an approval sends nothing back.",
    postExpansion: true,
  },
  "gate/pre-approvable-not-allowed": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.preApprovable` on the gate of `x-ofs.proofPlan` or `x-ofs.proposeCriteria`: its answer approves what the stage just wrote, which nobody could have read when the earlier approval was given.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
