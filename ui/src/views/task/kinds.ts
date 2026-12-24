/**
 * The kinds of event the timeline shows and filters by, with the chip that shows or hides each.
 * An event of a type this page does not know, or of a newer `schemaVersion`, is of kind "other":
 * shown as stored, never dropped.
 */
import { z } from "zod";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import type { IconName } from "../../kit/icons.tsx";

/** The event schema version this page reads. */
export const KNOWN_SCHEMA = 1;

export type Kind =
  | "turn"
  | "check"
  | "permission"
  | "edge"
  | "gate"
  | "person"
  | "output"
  | "commit"
  | "session"
  | "error"
  | "score"
  | "proof"
  | "lifecycle"
  | "runtime"
  | "other";

export interface KindChip {
  readonly kind: Kind;
  readonly label: string;
  readonly icon: IconName;
  /** Hidden until the reader shows it: runtime bookkeeping. */
  readonly hidden: boolean;
}

/** The chips, in the order the timeline shows them. */
export const KINDS: readonly KindChip[] = [
  { kind: "person", label: "People", icon: "person", hidden: false },
  { kind: "turn", label: "Agent turns", icon: "turn", hidden: false },
  { kind: "check", label: "Checks", icon: "check-ran", hidden: false },
  { kind: "permission", label: "Permissions", icon: "shield", hidden: false },
  { kind: "edge", label: "Edges", icon: "edge", hidden: false },
  { kind: "gate", label: "Gates", icon: "gate", hidden: false },
  { kind: "output", label: "Outputs", icon: "output", hidden: false },
  { kind: "commit", label: "Commits", icon: "commit", hidden: false },
  { kind: "session", label: "Sessions", icon: "session", hidden: false },
  { kind: "error", label: "Errors", icon: "error", hidden: false },
  { kind: "score", label: "Scores", icon: "score", hidden: false },
  { kind: "proof", label: "Proof & review", icon: "proof", hidden: false },
  { kind: "lifecycle", label: "Stages", icon: "stage", hidden: false },
  { kind: "other", label: "Other", icon: "unknown", hidden: false },
  { kind: "runtime", label: "Runtime steps", icon: "runtime", hidden: true },
];

export const KIND_ICON = {
  turn: "turn",
  check: "check-ran",
  permission: "shield",
  edge: "edge",
  gate: "gate",
  person: "person",
  output: "output",
  commit: "commit",
  session: "session",
  error: "error",
  score: "score",
  proof: "proof",
  lifecycle: "stage",
  runtime: "runtime",
  other: "unknown",
} satisfies { readonly [K in Kind]: IconName };

const KIND_OF = new Map<string, Kind>([
  ["turn.started", "turn"],
  ["turn.completed", "turn"],
  ["check.ran", "check"],
  ["bench.check.ran", "check"],
  ["permission.decided", "permission"],
  ["edge.chosen", "edge"],
  ["edge.rejected", "edge"],
  ["gate.evaluated", "gate"],
  ["gate.rejected", "gate"],
  ["gate.opened", "gate"],
  ["gate.resumed", "gate"],
  ["gate.answered", "person"],
  ["gate.answer_rejected", "person"],
  ["task.cancelled", "person"],
  ["task.retried", "person"],
  ["task.override", "person"],
  ["output.accepted", "output"],
  ["output.rejected", "output"],
  // A document is what a stage produced, like its outputs, so it rides the same chip rather
  // than a chip, an icon and a word of its own (the views are going to be redesigned).
  ["document.attached", "output"],
  ["document.not_found", "output"],
  ["document.refused", "output"],
  ["workspace.committed", "commit"],
  // A target sync can make a merge commit on the task's branch (docs/delivery.md).
  ["deliver.synced", "commit"],
  ["session.started", "session"],
  ["session.resumed", "session"],
  ["session.configured", "session"],
  ["error", "error"],
  ["task.failed", "error"],
  ["visit.limit", "error"],
  ["score.recorded", "score"],
  ["score.rejected", "score"],
  ["score.failed", "score"],
  ["bench.trial.ended", "score"],
  ["proof.plan.recorded", "proof"],
  ["proof.plan.approved", "proof"],
  ["proof.agent_evidence.ignored", "proof"],
  ["proof.evidence.collected", "proof"],
  ["proof.tamper.flagged", "proof"],
  ["risk.computed", "proof"],
  ["review.assigned", "proof"],
  ["review.skipped", "proof"],
  ["task.created", "lifecycle"],
  ["task.completed", "lifecycle"],
  ["stage.started", "lifecycle"],
  ["stage.ended", "lifecycle"],
  ["scope.entered", "lifecycle"],
  ["scope.left", "lifecycle"],
  ["step.committed", "runtime"],
  ["workspace.prepared", "runtime"],
  ["workspace.lock_removed", "runtime"],
  ["runner.started", "runtime"],
  ["runner.stopped", "runtime"],
  ["work.stopped", "lifecycle"],
  ["visit.counted", "runtime"],
]);

/** How an event's schema version reads: absent, one this page knows, newer, or not a number. */
export type SchemaReading = "known" | "newer" | "unreadable";

const version = z.number();

export function schemaReading(event: EventView): SchemaReading {
  if (event.schemaVersion === undefined) return "known";
  const parsed = version.safeParse(event.schemaVersion);
  if (!parsed.success) return "unreadable";
  return parsed.data > KNOWN_SCHEMA ? "newer" : "known";
}

/** True when this page cannot read the event as its type: an unknown type or a newer schema. */
export function isUnknown(event: EventView): boolean {
  return !KIND_OF.has(event.type) || schemaReading(event) !== "known";
}

export function kindOf(event: EventView): Kind {
  if (isUnknown(event)) return "other";
  return KIND_OF.get(event.type) ?? "other";
}
