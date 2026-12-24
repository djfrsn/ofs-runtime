/** The view of a task beside its timeline, as a tab under its head: Evidence. */
import type { ReactNode } from "react";
import { EvidenceView } from "./evidence.tsx";
import type { EvidenceData } from "./evidence-reads.ts";
import { useTaskPlace } from "./place.ts";
import type { TaskData } from "./reads.ts";

interface ViewTab {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
  readonly disabled?: boolean;
  readonly hint?: string;
}

const LABELS = {
  timeline: "Timeline",
  evidence: "Evidence",
} as const;

/**
 * The tab that is open, how another is opened, and the tabs after the timeline's. A server that
 * does not answer for the evidence leaves its tab off.
 */
export function useViews(
  task: TaskData,
  evidence: EvidenceData | null,
  now: string,
) {
  const [place, go] = useTaskPlace(task.factory.id, task.id);
  const more: ViewTab[] = [
    evidence === null
      ? {
          value: LABELS.evidence,
          label: LABELS.evidence,
          content: null,
          disabled: true,
          hint: "This server does not say",
        }
      : {
          value: LABELS.evidence,
          label: LABELS.evidence,
          content: <EvidenceView task={task} evidence={evidence} now={now} />,
        },
  ];
  const open = more.find(
    (tab) => tab.label.toLowerCase() === place.view && tab.disabled !== true,
  );
  return {
    value: open?.value ?? LABELS.timeline,
    onChange: (label: string) => {
      go({ view: label === LABELS.evidence ? "evidence" : "timeline" });
    },
    more,
    /** The document that is open in the place of the tabs. */
    document: place.view === "documents" ? place.doc : undefined,
  };
}
