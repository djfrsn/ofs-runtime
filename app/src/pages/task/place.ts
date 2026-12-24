/**
 * Where on the page of a task the reader is, beyond the task: one of its views (`?view=evidence`,
 * or in the place of its timeline a document, `?view=documents&doc=<name>`, the page of its
 * reviews, `?view=review`, its evidence sheet, `?view=sheet`, its commits,
 * `?view=commits`, or the files it changed, `?view=files`), or one visit of a stage in
 * depth (`?stage=<n>`: its place among the task's visits). An event has an address of its own
 * (`/<factory>/tasks/<task>/events/<event>`), which opens the visit the event is of.
 */
import { useCallback, useSyncExternalStore } from "react";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";

const VIEWS = [
  "timeline",
  "evidence",
  "documents",
  "review",
  "sheet",
  "commits",
  "files",
] as const;
type TaskView = (typeof VIEWS)[number];

export interface TaskPlace {
  readonly view: TaskView;
  /** The document that is open. */
  readonly doc: string | undefined;
  /** The visit that is open in depth. */
  readonly stage: number | undefined;
}

const HERE = "http://control-room.invalid";

/** What the search of an address says; what it does not say well is read as not said. */
export function readTaskPlace(address: string): TaskPlace {
  const { searchParams } = new URL(address, HERE);
  const view = VIEWS.find((one) => one === searchParams.get("view"));
  const stage = searchParams.get("stage") ?? "";
  return {
    view: view ?? "timeline",
    doc: searchParams.get("doc") ?? undefined,
    stage: /^[1-9]\d{0,5}$/.test(stage) ? Number(stage) : undefined,
  };
}

/** The address of a place of a task's page. */
export function taskPlaceAddress(
  factory: string,
  task: string,
  place: Partial<TaskPlace> = {},
): string {
  const search = new URLSearchParams();
  if (place.stage !== undefined) search.set("stage", String(place.stage));
  else if (place.view !== undefined && place.view !== "timeline") {
    search.set("view", place.view);
    if (place.doc !== undefined) search.set("doc", place.doc);
  }
  const said = search.toString();
  return taskAddress(factory, task) + (said === "" ? "" : `?${said}`);
}

/** Where the reader is, read again at every change of the address, and the way to another place. */
export function useTaskPlace(factory: string, task: string) {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const go = useCallback(
    (place: Partial<TaskPlace>) =>
      addresses.go(taskPlaceAddress(factory, task, place)),
    [addresses, factory, task],
  );
  return [readTaskPlace(address), go] as const;
}
