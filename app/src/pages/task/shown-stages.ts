/**
 * Which of a task's stages stand in its timeline: the one the task is in, and the earlier ones a
 * person brought back, one by one from the task's path or by a link, or all of them with the row at
 * the timeline's start.
 */
import { useState } from "react";
import { flushSync } from "react-dom";
import { toStart } from "../../kit/scroller.ts";
import type { Entry } from "./entry.ts";
import { isOnItsWay } from "./messages.ts";
import type { TaskData } from "./reads.ts";
import { type SmallSteps, visitOf } from "./small-steps.ts";

/** The id of the place in the timeline where a visit's rows begin. */
export const visitPlaceId = (n: number) => `visit-${n}`;

/** A row, and the visit it stands with: its own, or that of the row before it. */
export interface Placed {
  readonly entry: Entry;
  readonly visit: number;
}

/** What has no visit of its own, as an answered gate or a message, came while the one before it was the last. */
export function placedOf(entries: readonly Entry[]): readonly Placed[] {
  let visit =
    entries.map(visitOf).find((n): n is number => n !== undefined) ?? 1;
  return entries.map((entry) => {
    visit = visitOf(entry) ?? visit;
    return { entry, visit };
  });
}

/** The visit the timeline shows by itself, with what came after it began: the newest row's. */
export const currentVisitOf = (entries: readonly Entry[]): number =>
  entries
    .filter((entry) => !isOnItsWay(entry))
    .map(visitOf)
    .findLast((n) => n !== undefined) ?? 1;

/** What holds the task, and a message nobody got, are on the timeline whatever came after them. */
const stays = (entry: Entry) =>
  entry.kind === "hold" ||
  (entry.kind === "message" && entry.stand === "missed");

const visitsIn = (placed: readonly Placed[]) =>
  new Set(placed.map(({ visit }) => visit)).size;

/** The rows that are on the timeline, and what its first one says of those that are not. */
export function splitAt(
  placed: readonly Placed[],
  /** The first visit of what the timeline shows by itself. */
  from: number,
  stages: Pick<ShownStages, "isShown" | "all">,
) {
  const isThere = ({ visit }: Placed) => visit >= from || stages.isShown(visit);
  const hidden = visitsIn(placed.filter((one) => !isThere(one)));
  const open = stages.all && hidden === 0;
  return {
    shown: placed.filter((one) => isThere(one) || stays(one.entry)),
    earlier: {
      /** The visits that are not shown; while the row is open, all of those it brought back. */
      count: open
        ? visitsIn(placed.filter(({ visit }) => visit < from))
        : hidden,
      open,
    },
  };
}

export interface ShownStages {
  readonly isOpen: (n: number) => boolean;
  /** Whether a person has that visit in the timeline, open or closed. */
  readonly isShown: (n: number) => boolean;
  /** Every earlier visit was brought back, but for those that were taken away since. */
  readonly all: boolean;
  /** Whether a visit is there with all the others: closed, its row stays. */
  readonly isAmongAll: (n: number) => boolean;
  /** Brings back every earlier visit, those that were not open closed, or takes all of them away. */
  readonly turnAll: (all: boolean) => void;
  /** The visits that are open: another set each time one is opened or closed. */
  readonly opened: ReadonlySet<number>;
  /** Whether the conversation of that visit is open. */
  readonly isTalking: (n: number) => boolean;
  /** The place the address names, where it names one. */
  readonly at: string | undefined;
  /** A press on a step of the path: opens its visits and goes to the first, or takes them away. */
  readonly press: (visits: readonly number[]) => void;
  /** Opens those visits, where they are not open, and goes to the first. */
  readonly show: (visits: readonly number[]) => void;
  /** A press on the row of an opened visit, whose step of the path has the id `step`. */
  readonly close: (n: number, step: string) => void;
  /** Of a visit whose row is there whatever is opened: whether a person closed it. */
  readonly isShut: (n: number) => boolean;
  /** A press on the row of such a visit, which stays where it is. */
  readonly turn: (n: number, open: boolean) => void;
}

const NONE: ReadonlySet<number> = new Set();

/** The visit an address names, or the one it is folded into; none the task does not have. */
function linkedOf(
  task: TaskData,
  small: SmallSteps,
  n: number | undefined,
): number | undefined {
  if (n === undefined || n > task.stageVisits.length) return undefined;
  return small.get(n) ?? n;
}

export function useShownStages(
  task: TaskData,
  small: SmallSteps,
  /** The visit the address names. */
  link: number | undefined,
  /** The visit the timeline shows by itself (`currentVisitOf`): those before it are the earlier ones. */
  current: number,
  timeline: {
    /** Whether the timeline is the view that is shown, and what shows it. */
    readonly shown: boolean;
    readonly show: () => void;
    /** The visits whose conversations are open in it, and what closes some. */
    readonly talks: readonly number[];
    readonly endTalks: (visits: readonly number[]) => void;
  },
): ShownStages {
  const linked = linkedOf(task, small, link);
  const [kept, setKept] = useState<{
    readonly link?: number | undefined;
    readonly opened: ReadonlySet<number>;
  }>({ opened: NONE });
  const [shut, setShut] = useState(NONE);
  const [brought, setBrought] = useState({ all: false, away: NONE });
  // The rows of an earlier visit whose conversation is open are there, and stay when it is closed.
  const [talked, setTalked] = useState(NONE);
  const { talks } = timeline;
  if (talks.some((n) => !talked.has(n)))
    setTalked(new Set([...talked, ...talks]));
  let { opened } = kept;
  if (kept.link !== linked) {
    if (linked !== undefined) opened = new Set([...opened, linked]);
    setKept({ link: linked, opened });
  }
  const put = (next: ReadonlySet<number>) =>
    setKept({ link: linked, opened: next });
  const isOpen = (n: number) => timeline.shown && opened.has(n);
  const isAmongAll = (n: number) =>
    n < current && brought.all && !brought.away.has(n);
  const isShown = (n: number) =>
    timeline.shown &&
    (opened.has(n) || isAmongAll(n) || (n < current && talked.has(n)));
  /** Their rows go away, and with them the conversations under them. */
  const letGo = (visits: readonly number[]) => {
    const gone = visits.filter((n) => n < current);
    setTalked(new Set([...talked].filter((n) => !gone.includes(n))));
    timeline.endTalks(gone);
  };
  const without = (visits: readonly number[]) =>
    new Set([...opened].filter((n) => !visits.includes(n)));
  const show = (visits: readonly number[]) => {
    timeline.show();
    // Drawn at once, so that what is gone to is there.
    flushSync(() => {
      put(new Set([...opened, ...visits]));
      setBrought(({ all, away }) => ({
        all,
        away: new Set([...away].filter((n) => !visits.includes(n))),
      }));
    });
    const place = document.getElementById(visitPlaceId(visits[0] ?? 0));
    if (place !== null) toStart(place);
  };
  return {
    isOpen,
    isShown,
    all: brought.all,
    isAmongAll,
    isTalking: (n) => talks.includes(n),
    turnAll: (all) => {
      if (!all) letGo([...talked]);
      put(
        all
          ? new Set(opened)
          : new Set([...opened].filter((n) => n >= current)),
      );
      setBrought({ all, away: NONE });
    },
    opened,
    at: linked === undefined ? undefined : visitPlaceId(linked),
    press: (visits) => {
      if (visits.some(isShown)) {
        put(without(visits));
        letGo(visits);
        // The one the task is in is not taken away: later it is among the others.
        setBrought(({ all, away }) => ({
          all,
          away: new Set([...away, ...visits.filter((n) => n < current)]),
        }));
        return;
      }
      show(visits);
    },
    show,
    close: (n, step) => {
      flushSync(() => {
        put(without([n]));
        letGo([n]);
      });
      // The row that had the focus is gone. Its step may be folded away: then the line that folds it.
      const next =
        document.getElementById(step) ??
        [...document.querySelectorAll<HTMLElement>("[data-steps]")]
          .find((fold) => fold.dataset["steps"]?.split(" ").includes(step))
          ?.querySelector("button");
      next?.focus({ preventScroll: true });
    },
    isShut: (n) => shut.has(n),
    turn: (n, open) => {
      put(open ? new Set([...opened, n]) : without([n]));
      setShut(
        open
          ? new Set([...shut].filter((one) => one !== n))
          : new Set([...shut, n]),
      );
    },
  };
}
