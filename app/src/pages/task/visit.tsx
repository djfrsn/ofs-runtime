/**
 * One visit of a stage in depth, in place of the task's page: `?stage=<n>`, or the address of one
 * event, which opens the visit the event is of with the event in view.
 */
import type { ReactNode } from "react";
import type { PageProps } from "../registry.ts";
import { readTaskPlace, taskPlaceAddress, useTaskPlace } from "./place.ts";
import type { BlueprintData, TaskData } from "./reads.ts";

/** The step of a visit in the top bar, and the way back to its task; none on the task's own page. */
export function useVisitCrumb(
  props: PageProps,
  task: TaskData | undefined,
): { readonly label: string; readonly back: string } | undefined {
  const { factory, task: id = "" } = props;
  // Read as a hook reads: at every drawing, whatever it says.
  const [place] = useTaskPlace(factory, id);
  if (place.stage === undefined && props.event === undefined) return undefined;
  const visit =
    place.stage === undefined ? undefined : task?.stageVisits[place.stage - 1];
  return {
    label: visit?.stage ?? (props.event === undefined ? "Stage" : "Event"),
    back: taskPlaceAddress(factory, id),
  };
}

/** The visit that is open, or the task's own page (`children`) when none is. */
export function VisitPage(props: {
  readonly place: PageProps;
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
  readonly children: ReactNode;
}) {
  const { factory, id } = { factory: props.task.factory.id, id: props.task.id };
  const [place] = useTaskPlace(factory, id);
  if (place.stage === undefined && props.place.event === undefined)
    return props.children;
  return props.children;
}

export { readTaskPlace };
