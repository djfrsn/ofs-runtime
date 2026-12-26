/**
 * Diagnostic codes of `x-ofs.deliver`, the delivery step of a leaf stage (docs/delivery.md).
 * Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const DELIVER_CODES = {
  "x-ofs/deliver-on-scope-stage": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.deliver` on a stage that holds nested stages: only a leaf stage does work of its own, so nothing would ever be delivered.",
  },
  "x-ofs/deliver-with-run": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.deliver` next to `x-ofs.run`: a command stage runs no turn, so nothing supplies the words of the pull request's description.",
  },
  "x-ofs/deliver-with-review": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.deliver` next to `x-ofs.review`: both set the stage's output schema, and a review stage may not change files.",
  },
  "x-ofs/deliver-with-output-schema": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.deliver` next to `x-ofs.outputSchema`: the runtime sets the outputs of a delivering stage (the title, the summary, the approach and the key functions).",
  },
  "x-ofs/invalid-tracker": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.tracker.url` cannot hold a ticket key: it is not an https address, or it does not hold `{key}` exactly once.",
  },
  "x-ofs/invalid-task-tag": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.taskTag` is empty, is no text, or holds anything but letters, digits and hyphens.",
  },
  "x-ofs/deliver-rework": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "Delivery rework needs checks or `sync`, and a writable sibling agent stage.",
    postExpansion: true,
  },
  "x-ofs/deliver-sync": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.deliver.sync` without `x-ofs.deliver.rework`: a conflict of the merge goes back through rework, so a stage that syncs needs one.",
    postExpansion: true,
  },
  "x-ofs/deliver-several-repositories": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "A factory whose task workspace holds several repositories declares `x-ofs.deliver`: this patch delivers one repository per task.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
