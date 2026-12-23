/** The views of a task beside its timeline, as the tabs under its head: Evidence and Documents. */
import type { ReactNode } from "react";
import { type TaskView, useTaskPlace } from "./place.ts";
import type { TaskData } from "./reads.ts";

interface ViewTab {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
  readonly count?: number | undefined;
}

const LABELS: Record<TaskView, string> = {
  timeline: "Timeline",
  evidence: "Evidence",
  documents: "Documents",
};

/** The tab that is open, how another is opened, and the tabs after the timeline's. */
export function useViews(task: TaskData, _now: string) {
  const [place, go] = useTaskPlace(task.factory.id, task.id);
  const more: ViewTab[] = [
    { value: LABELS.evidence, label: LABELS.evidence, content: null },
    {
      value: LABELS.documents,
      label: LABELS.documents,
      content: null,
      count: task.documents?.length,
    },
  ];
  return {
    value: LABELS[place.view],
    onChange: (label: string) => {
      const view = (Object.keys(LABELS) as TaskView[]).find(
        (one) => LABELS[one] === label,
      );
      if (view !== undefined) go({ view });
    },
    more,
  };
}
