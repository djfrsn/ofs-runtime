/**
 * Which of a task's stages stand in its timeline: the one the task is in, and the earlier ones a
 * person opened from the task's path or came to by a link.
 */
import { useState } from "react";
import { flushSync } from "react-dom";
import { toStart } from "../../kit/scroller.ts";
import type { Entry } from "./entry.ts";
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

/** What holds the task, and a message nobody got, are on the timeline whatever came after them. */
const stays = (entry: Entry) =>
  entry.kind === "hold" ||
  (entry.kind === "message" && entry.stand === "missed");

/** The rows that are on the timeline, and those of earlier stages that are not. */
export function splitAt(
  placed: readonly Placed[],
  /** The first visit of what the timeline shows by itself. */
  from: number,
  stages: Pick<ShownStages, "isOpen">,
) {
  const isShown = ({ entry, visit }: Placed) =>
    visit >= from || stages.isOpen(visit) || stays(entry);
  return {
    shown: placed.filter(isShown),
    earlier: placed.filter((one) => !isShown(one)),
  };
}

export interface ShownStages {
  readonly isOpen: (n: number) => boolean;
  /** The visits that are open: another set each time one is opened or closed. */
  readonly opened: ReadonlySet<number>;
  /** The place the address names, where it names one. */
  readonly at: string | undefined;
  /** A press on a step of the path: opens its visits and goes to the first, or closes them. */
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
  /** Whether the timeline is the view that is shown, and what shows it. */
  timeline: { readonly shown: boolean; readonly show: () => void },
): ShownStages {
  const linked = linkedOf(task, small, link);
  const [kept, setKept] = useState<{
    readonly link?: number | undefined;
    readonly opened: ReadonlySet<number>;
  }>({ opened: NONE });
  const [shut, setShut] = useState(NONE);
  let { opened } = kept;
  if (kept.link !== linked) {
    if (linked !== undefined) opened = new Set([...opened, linked]);
    setKept({ link: linked, opened });
  }
  const put = (next: ReadonlySet<number>) =>
    setKept({ link: linked, opened: next });
  const isOpen = (n: number) => timeline.shown && opened.has(n);
  const show = (visits: readonly number[]) => {
    timeline.show();
    // Drawn at once, so that what is gone to is there.
    flushSync(() => put(new Set([...opened, ...visits])));
    const place = document.getElementById(visitPlaceId(visits[0] ?? 0));
    if (place !== null) toStart(place);
  };
  const without = (n: number) =>
    new Set([...opened].filter((one) => one !== n));
  return {
    isOpen,
    opened,
    at: linked === undefined ? undefined : visitPlaceId(linked),
    press: (visits) => {
      if (visits.some(isOpen)) {
        put(new Set([...opened].filter((n) => !visits.includes(n))));
        return;
      }
      show(visits);
    },
    show,
    close: (n, step) => {
      flushSync(() => put(without(n)));
      // The row that had the focus is gone. Its step may be folded away: then the line that folds it.
      const next =
        document.getElementById(step) ??
        [...document.querySelectorAll<HTMLElement>(".ofs-path-rest")]
          .find((rest) => rest.dataset["steps"]?.split(" ").includes(step))
          ?.querySelector("button");
      next?.focus({ preventScroll: true });
    },
    isShut: (n) => shut.has(n),
    turn: (n, open) => {
      put(open ? new Set([...opened, n]) : without(n));
      setShut(
        open
          ? new Set([...shut].filter((one) => one !== n))
          : new Set([...shut, n]),
      );
    },
  };
}
