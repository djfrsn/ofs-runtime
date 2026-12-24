/**
 * The view of a task beside its timeline, as a tab under its head: Evidence. And what stands in the
 * place of the tabs when it is opened from the list beside the task.
 */
import type { ReactNode } from "react";
import { ChangeView } from "./changes.tsx";
import { DocumentView } from "./documents.tsx";
import { EvidenceView } from "./evidence.tsx";
import type { EvidenceData } from "./evidence-reads.ts";
import { MadeView } from "./made.tsx";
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
 * What is open in the place of the tabs: a document, the page of the task's reviews, its evidence
 * sheet, its commits, or the files it changed.
 */
function inPlace(
  task: TaskData,
  place: ReturnType<typeof useTaskPlace>[0],
  now: string,
): ReactNode | undefined {
  const { view, doc } = place;
  if (view === "commits" || view === "files")
    return <ChangeView task={task} view={view} now={now} />;
  if (view === "review" || view === "sheet")
    return <MadeView task={task} view={view} />;
  if (view !== "documents" || doc === undefined) return undefined;
  return <DocumentView task={task} name={doc} now={now} />;
}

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
    /** What is open in the place of the tabs, where something is. */
    inPlace: inPlace(task, place, now),
  };
}
