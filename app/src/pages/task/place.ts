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
 * conversation of that visit, opened in its page. On the timeline `conversation=<n>` is the one of
 * such a visit, opened under the line of its worker, once for each that is open. `thought=<row>`
 * with either is the thought to go to in the one that was opened last, and leaves the address once
 * that is done.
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
  /** The visits whose conversations are open in the timeline, the one opened last at the end. */
  readonly talks: readonly number[];
  /** The thought of the conversation to go to, by the id of its row. */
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

/** Beside a stage the word is about that stage's page, and none is open in the timeline. */
const talksIn = (search: URLSearchParams): readonly number[] =>
  search.has("stage")
    ? []
    : [...new Set(search.getAll(CONVERSATION).map(visitIn))].filter(
        (n) => n !== undefined,
      );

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
    talks: talksIn(searchParams),
    thought: searchParams.get(THOUGHT) ?? undefined,
  };
}

/** Puts the conversations that are open in the timeline into an address, and the thought in one. */
function sayTalks(
  search: URLSearchParams,
  { talks = [], thought }: Partial<TaskPlace>,
): void {
  for (const n of talks) search.append(CONVERSATION, String(n));
  if (talks.length > 0 && thought !== undefined) search.set(THOUGHT, thought);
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
    sayTalks(search, place);
  }
  const said = search.toString();
  return taskAddress(factory, task) + (said === "" ? "" : `?${said}`);
}

/**
 * Where the reader is, read again at every change of the address, and the way to another place,
 * which keeps the tab that is shown beside it and the conversations that are open, unless it names
 * others.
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
    (place: Partial<TaskPlace>) => {
      const here = readTaskPlace(addresses.current());
      addresses.go(
        taskPlaceAddress(
          factory,
          task,
          { side: sideOf(here, usual), talks: here.talks, ...place },
          usual,
        ),
      );
    },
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
 * The visits whose conversations are open in the timeline, as the address says them, and the way to
 * open and close some, at a thought where one is named. It changes those words of the address and
 * nothing else of it, and makes no entry of the history: the page is the same before and after.
 */
export function useTalks() {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const turn = useCallback(
    (visits: readonly number[], open: boolean, thought?: string) => {
      const { talks } = readTaskPlace(addresses.current());
      if (!open && !talks.some((n) => visits.includes(n))) return;
      const here = new URL(addresses.current(), HERE);
      here.searchParams.delete(CONVERSATION);
      here.searchParams.delete(THOUGHT);
      const others = talks.filter((n) => !visits.includes(n));
      for (const n of open ? [...others, ...visits] : others)
        here.searchParams.append(CONVERSATION, String(n));
      if (thought !== undefined) here.searchParams.set(THOUGHT, thought);
      addresses.replace(here.pathname + here.search + here.hash);
    },
    [addresses],
  );
  return { talks: readTaskPlace(address).talks, turn };
}

/**
 * The thought the address asks to go to in the conversation of the visit, the way to ask for one on
 * the page that is open, and what is to be called once it was gone to: the address then no longer
 * names it, so that asking for the same one goes there again. None makes an entry of the history.
 * `n` is the visit whose conversation asks: of several in the timeline the thought is of the one
 * that was opened last.
 */
export function useAskedThought(n: number) {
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
  const { thought, talks } = readTaskPlace(address);
  const isMine = talks.length === 0 || talks.at(-1) === n;
  return { thought: isMine ? thought : undefined, open, reached };
}
