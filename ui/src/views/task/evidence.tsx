/**
 * The task's evidence sheet: the HTML `ofs evidence <task>` writes, served by `ofs ui` at
 * `/api/task/<id>/sheet` when the task has an approved proof plan. Whether it has one is read
 * from the log as the server reads it (`src/proof/summary.ts`): the latest plan recorded, and an
 * approval of that same plan. Without one, the words are the inbox's.
 */
import { z } from "zod";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import { lenient, text } from "./payload.ts";

export type SheetState = "none" | "unapproved" | "approved";

const digest = lenient(z.object({ planDigest: text }));

export function sheetState(events: readonly EventView[]): SheetState {
  let state: SheetState = "none";
  let recorded: string | undefined;
  for (const event of events) {
    if (event.type === "proof.plan.recorded") {
      recorded = digest.parse(event.payload).planDigest;
      state = "unapproved";
    } else if (
      event.type === "proof.plan.approved" &&
      state !== "none" &&
      digest.parse(event.payload).planDigest === recorded
    ) {
      state = "approved";
    }
  }
  return state;
}

const WORDS = {
  none: "no evidence sheet: this task has no proof plan",
  unapproved:
    "no evidence sheet yet: this task has a proof plan, but nobody has approved it",
} as const;

export function EvidenceSheet(props: {
  readonly taskId: string;
  readonly state: SheetState;
}) {
  if (props.state !== "approved") {
    return <span className="text-muted">{WORDS[props.state]}</span>;
  }
  return (
    <a
      data-slot="evidence-link"
      href={`/api/task/${encodeURIComponent(props.taskId)}/sheet`}
      target="_blank"
      rel="noopener noreferrer"
    >
      Open the evidence sheet
    </a>
  );
}
