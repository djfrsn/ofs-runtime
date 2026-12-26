/**
 * Where on the page of a task the reader is, beyond the task: one of its views (`?view=evidence`,
 * or in the place of its timeline a document, `?view=documents&doc=<name>`, the page of its
 * reviews, `?view=review`, its evidence sheet, `?view=sheet`, or the files it changed,
 * `?view=files`; `?view=commits` is its timeline with the list of its commits open over it), or one visit of a stage in
 * depth (`?stage=<n>`: its place among the task's visits). `?open=<n>` is the timeline at the rows
 * of such a visit, which are opened there. An event has an address of its own
 * (`/<factory>/tasks/<task>/events/<event>`), which opens the visit the event is of. Beside a view
 * stands the tab of the card about the task, `?side=artifacts` or `?side=metadata`, said only where
 * it is not the one the view opens with. `conversation=open`, beside a visit or an event, is the
 * conversation of that visit, opened in its page; `thought=<row>` with it is the thought to go to
 * there, and leaves the address once that is done.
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

const SIDES = ["artifacts", "metadata"] as const;
export type TaskSide = (typeof SIDES)[number];

/** The views that are opened from the list of artifacts, which opens with them. */
const IN_ARTIFACTS: ReadonlySet<TaskView> = new Set<TaskView>([
  "documents",
  "review",
  "sheet",
  "commits",
  "files",
]);

export interface TaskPlace {
  readonly view: TaskView;
  /** The document that is open. */
  readonly doc: string | undefined;
  /** The visit that is open in depth. */
  readonly stage: number | undefined;
  /** The visit whose rows the timeline opens at. */
  readonly open: number | undefined;
  /** The tab beside it that the address names; `sideOf` says which is shown. */
  readonly side: TaskSide | undefined;
  /** The conversation of the visit is open. */
  readonly conversation: boolean;
  /** The thought of that conversation to go to, by the id of its row. */
  readonly thought: string | undefined;
}

/** The tab beside the timeline: what a completed task made is what one comes for, else its facts. */
export const usualSide = ({ status }: { readonly status: string }): TaskSide =>
  status === "completed" ? "artifacts" : "metadata";

const sideWith = (view: TaskView, usual: TaskSide): TaskSide =>
  IN_ARTIFACTS.has(view) ? "artifacts" : usual;

/** The tab that is shown beside a place: the one its address names, or the one its view opens with. */
export const sideOf = (
  { view, side }: TaskPlace,
  usual: TaskSide = "metadata",
): TaskSide => side ?? sideWith(view, usual);

const CONVERSATION = "conversation";
const THOUGHT = "thought";
const HERE = "http://control-room.invalid";

const visitIn = (said: string | null) =>
  said !== null && /^[1-9]\d{0,5}$/.test(said) ? Number(said) : undefined;

/** What the search of an address says; what it does not say well is read as not said. */
export function readTaskPlace(address: string): TaskPlace {
  const { searchParams } = new URL(address, HERE);
  const view = VIEWS.find((one) => one === searchParams.get("view"));
  return {
    view: view ?? "timeline",
    doc: searchParams.get("doc") ?? undefined,
    side: SIDES.find((one) => one === searchParams.get("side")),
    stage: visitIn(searchParams.get("stage")),
    open: visitIn(searchParams.get("open")),
    conversation: searchParams.get(CONVERSATION) === "open",
    thought: searchParams.get(THOUGHT) ?? undefined,
  };
}

/** The address of a place of a task's page. */
export function taskPlaceAddress(
  factory: string,
  task: string,
  place: Partial<TaskPlace> = {},
  usual: TaskSide = "metadata",
): string {
  const search = new URLSearchParams();
  if (place.stage !== undefined) {
    search.set("stage", String(place.stage));
    if (place.conversation === true) search.set(CONVERSATION, "open");
    if (place.thought !== undefined) search.set(THOUGHT, place.thought);
  } else {
    const { view = "timeline", doc, side } = place;
    if (view !== "timeline") {
      search.set("view", view);
      if (doc !== undefined) search.set("doc", doc);
    }
    if (side !== undefined && side !== sideWith(view, usual))
      search.set("side", side);
  }
  const said = search.toString();
  return taskAddress(factory, task) + (said === "" ? "" : `?${said}`);
}

/**
 * Where the reader is, read again at every change of the address, and the way to another place,
 * which keeps the tab that is shown beside it unless it names one.
 */
export function useTaskPlace(
  factory: string,
  task: string,
  /** `usualSide` of the task, where the place is changed or its tab is shown. */
  usual: TaskSide = "metadata",
) {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const go = useCallback(
    (place: Partial<TaskPlace>) =>
      addresses.go(
        taskPlaceAddress(
          factory,
          task,
          {
            side: sideOf(readTaskPlace(addresses.current()), usual),
            ...place,
          },
          usual,
        ),
      ),
    [addresses, factory, task, usual],
  );
  return [readTaskPlace(address), go] as const;
}

/**
 * Whether the conversation of the visit is open, as the address says it, and the way to open and
 * close it, which changes that word of the address and nothing else of it. It is the same page
 * before and after, so it makes no entry of the history.
 */
export function useConversation(): readonly [boolean, (open: boolean) => void] {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const turn = useCallback(
    (open: boolean) => {
      const here = new URL(addresses.current(), HERE);
      if (open) here.searchParams.set(CONVERSATION, "open");
      else {
        here.searchParams.delete(CONVERSATION);
        here.searchParams.delete(THOUGHT);
      }
      addresses.replace(here.pathname + here.search + here.hash);
    },
    [addresses],
  );
  return [readTaskPlace(address).conversation, turn];
}

/**
 * The thought the address asks to go to in the conversation of the visit, the way to ask for one on
 * the page that is open, and what is to be called once it was gone to: the address then no longer
 * names it, so that asking for the same one goes there again. None makes an entry of the history.
 */
export function useAskedThought() {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const open = useCallback(
    (thought: string) => {
      const here = new URL(addresses.current(), HERE);
      here.searchParams.set(CONVERSATION, "open");
      here.searchParams.set(THOUGHT, thought);
      addresses.replace(here.pathname + here.search + here.hash);
    },
    [addresses],
  );
  const reached = useCallback(() => {
    const here = new URL(addresses.current(), HERE);
    here.searchParams.delete(THOUGHT);
    addresses.replace(here.pathname + here.search + here.hash);
  }, [addresses]);
  return { thought: readTaskPlace(address).thought, open, reached };
}
