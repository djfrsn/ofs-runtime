/** The way between the two places a task has on the page: its row in a plan, and its row in the queue. */
import { type RefObject, useEffect, useRef, useState } from "react";

export interface Place {
  readonly at: "plan" | "queue";
  readonly key: string;
}

export interface Places {
  /** What holds the rows of both. */
  readonly root: RefObject<HTMLDivElement | null>;
  /** Where the reader was brought last. */
  readonly marked: Place | undefined;
  /** Marks a row, scrolls to it and gives it the focus. It must be drawn by the same change. */
  readonly go: (place: Place) => void;
}

/** What a row says of itself, so that it is found. */
export const rowOf = (
  { at, key }: Place,
  marked: Place | undefined,
  fresh = false,
) => ({
  "data-at": at,
  "data-key": key,
  "data-marked":
    fresh || (marked?.at === at && marked.key === key) ? "true" : undefined,
  tabIndex: -1,
});

export function usePlaces(): Places {
  const root = useRef<HTMLDivElement>(null);
  const [marked, go] = useState<Place>();
  // Each time the reader asks it is another object, so the same row is gone to again.
  useEffect(() => {
    if (marked === undefined) return;
    const rows = root.current?.querySelectorAll<HTMLElement>("[data-at]") ?? [];
    const row = [...rows].find(
      ({ dataset }) =>
        dataset["at"] === marked.at && dataset["key"] === marked.key,
    );
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({
      block: "center",
      behavior: still?.matches ? "instant" : "smooth",
    });
  }, [marked]);
  return { root, marked, go };
}
