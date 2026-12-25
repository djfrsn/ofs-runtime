/**
 * The stages a person opened in the timeline from the task's path, or took off it there. A visit
 * nobody touched is a row as ever, so a visit that begins later is always there.
 */
import { useState } from "react";
import { flushSync } from "react-dom";
import { scrollerOf } from "../../kit/scroller.ts";
import type { TaskData } from "./reads.ts";

type Touched = ReadonlyMap<number, "open" | "off">;

const NONE: Touched = new Map();

/** The id of the place in the timeline where a visit's rows begin. */
export const visitPlaceId = (n: number) => `visit-${n}`;

export interface ShownStages {
  readonly isOpen: (n: number) => boolean;
  readonly isOff: (n: number) => boolean;
  /** A press on a step of the path: opens its visits and goes to the first, or takes them off. */
  readonly press: (visits: readonly number[], step: HTMLElement) => void;
  /** A press on the row of an opened visit, whose step of the path has the id `step`. */
  readonly close: (n: number, step: string) => void;
}

export function useShownStages(
  task: TaskData,
  /** Whether the timeline is the view that is shown, and what shows it. */
  timeline: { readonly shown: boolean; readonly show: () => void },
): ShownStages {
  const [kept, setKept] = useState({ task: task.id, touched: NONE });
  // What was opened is of its task: the page of another one starts without it.
  const touched = kept.task === task.id ? kept.touched : NONE;
  const put = (visits: readonly number[], as: "open" | "off") =>
    setKept({
      task: task.id,
      touched: new Map([
        ...touched,
        ...visits.map((n): [number, "open" | "off"] => [n, as]),
      ]),
    });
  const isOpen = (n: number) => timeline.shown && touched.get(n) === "open";
  return {
    isOpen,
    isOff: (n) => touched.get(n) === "off",
    press: (visits, step) => {
      const open = visits.filter(isOpen);
      if (open.length === 0) {
        timeline.show();
        // Drawn at once, so that what is gone to is there.
        flushSync(() => put(visits, "open"));
        document
          .getElementById(visitPlaceId(visits[0] ?? 0))
          ?.scrollIntoView({ block: "start" });
        return;
      }
      // In a narrow window the path is under the timeline: the step stays under the pointer.
      const was = step.getBoundingClientRect().top;
      flushSync(() => put(open, "off"));
      const moved = step.getBoundingClientRect().top - was;
      scrollerOf(step)?.scrollBy({ top: moved, behavior: "instant" });
    },
    close: (n, step) => {
      flushSync(() => put([n], "off"));
      // The row that had the focus is gone. Its step may be folded away: then the line that folds it.
      const next =
        document.getElementById(step) ??
        document.querySelector<HTMLElement>(".ofs-path-rest button");
      next?.focus({ preventScroll: true });
    },
  };
}
