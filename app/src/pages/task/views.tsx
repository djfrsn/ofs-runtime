/** The views of a task beside its timeline, as the tabs under its head: Evidence and Documents. */
import type { ReactNode } from "react";
import { Criteria } from "./criteria.tsx";
import { DocumentsView } from "./documents.tsx";
import type { EvidenceData } from "./evidence-reads.ts";
import { type TaskView, useTaskPlace, VIEWS } from "./place.ts";
import type { TaskData } from "./reads.ts";

interface ViewTab {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
  readonly count?: number | undefined;
  readonly disabled?: boolean;
  readonly hint?: string;
}

const LABELS = {
  timeline: "Timeline",
  evidence: "Evidence",
  documents: "Documents",
} satisfies Record<TaskView, string>;

/** What shows that the task did what was asked: its criteria, each with what is known of it. */
function Evidence(props: {
  readonly evidence: EvidenceData;
  readonly now: string;
}) {
  return <Criteria evidence={props.evidence} now={props.now} level={2} />;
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
          content: <Evidence evidence={evidence} now={now} />,
        },
    {
      value: LABELS.documents,
      label: LABELS.documents,
      content: <DocumentsView task={task} now={now} />,
      count: task.documents?.length,
    },
  ];
  const open = more.find(
    (tab) => tab.value === LABELS[place.view] && tab.disabled !== true,
  );
  return {
    value: open?.value ?? LABELS.timeline,
    onChange: (label: string) => {
      const view = VIEWS.find((one) => LABELS[one] === label);
      if (view !== undefined) go({ view });
    },
    more,
  };
}
