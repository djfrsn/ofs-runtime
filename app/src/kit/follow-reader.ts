/**
 * Where the reader of a list that grows is (`follow-window.tsx`): at its newest, which is then
 * followed, or at a row further up or a window that a row holds, which then stays where it is.
 */
import { type RefObject, useRef, useState } from "react";

/** As near to the end as this is at it, in pixels: a browser rounds where it scrolls to. */
const NEAR = 8;

export const endOf = (area: HTMLElement) =>
  area.scrollHeight - area.clientHeight;

export const WINDOW = ".ofs-window";

/** Its rows, with the rows in them, but none of a window that one of them holds. */
export const rowsIn = (area: HTMLElement) =>
  [...area.querySelectorAll("li")].filter(
    (row) => row.closest(WINDOW) === area,
  );

/** The last row, and not one that is in it. */
export const lastRowOf = (area: HTMLElement): HTMLElement | undefined =>
  rowsIn(area).findLast((row) => {
    const over = row.parentElement?.closest("li");
    return over == null || !area.contains(over);
  });

/** Where the newest is shown: the end, or the start of the last row where that is higher than the window. */
export function newestOf(area: HTMLElement): number {
  const row = lastRowOf(area);
  const end = endOf(area);
  if (row === undefined) return end;
  const under =
    row.getBoundingClientRect().top - area.getBoundingClientRect().top;
  return Math.min(end, area.scrollTop + under);
}

/** Where the window is held while its reader is at the newest: where that is shown, or the end. */
type Held = "newest" | "end";

function heldAt(area: HTMLElement): Held | undefined {
  if (Math.abs(newestOf(area) - area.scrollTop) <= NEAR) return "newest";
  return endOf(area) - area.scrollTop <= NEAR ? "end" : undefined;
}

/** The row at the top of what is seen, and how far under the window's edge it begins. */
interface Reading {
  readonly row: Element;
  readonly top: number;
}

/** The row that holds a window of its own, where that window is in sight. */
function windowIn(area: HTMLElement): Reading | undefined {
  const edge = area.getBoundingClientRect();
  for (const inner of area.querySelectorAll(WINDOW)) {
    const { top, bottom } = inner.getBoundingClientRect();
    const row = inner.closest("li");
    if (row !== null && bottom > edge.top && top < edge.bottom)
      return { row, top: row.getBoundingClientRect().top - edge.top };
  }
  return undefined;
}

function readingIn(area: HTMLElement): Reading | undefined {
  const edge = area.getBoundingClientRect().top;
  for (const row of rowsIn(area)) {
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom > edge) return { row, top: top - edge };
  }
  return undefined;
}

export type Box = RefObject<HTMLDivElement | null>;

export function useReader<Shown>(
  area: Box,
  /** The rows by their ids, and what the list shows, as they are now. */
  rows: readonly string[],
  shows: Shown,
) {
  const [left, setLeft] = useState<{
    readonly shown: Shown;
    /** Those the reader has seen. */
    readonly rows: ReadonlySet<string>;
    /** They are not at the newest: at it they read a window in the list, and nothing is new. */
    readonly away: boolean;
    /** A window in the list is in sight, whose own way to its newest stands in the middle. */
    readonly beside: boolean;
  }>();
  /** Unset while the reader is anywhere else: then nothing is followed. */
  const held = useRef<Held | undefined>("newest");
  const reading = useRef<Reading>(undefined);
  /** The row whose own window is in sight: it stays in place whatever changes over it. */
  const inner = useRef<Reading>(undefined);
  /** How it stood when it was measured last. */
  const stood = useRef({ top: 0, high: 0 });

  const measure = () => {
    if (area.current === null) return;
    stood.current = {
      top: area.current.scrollTop,
      high: area.current.scrollHeight,
    };
    const here = heldAt(area.current);
    inner.current = windowIn(area.current);
    held.current = inner.current === undefined ? here : undefined;
    if (held.current === undefined) {
      reading.current = readingIn(area.current);
      const away = here === undefined;
      const beside = inner.current !== undefined;
      setLeft((was) => {
        if (was === undefined)
          return { shown: shows, rows: new Set(rows), away, beside };
        const seen = away || rows.every((id) => was.rows.has(id));
        if (seen && was.away === away && was.beside === beside) return was;
        return {
          ...was,
          rows: seen ? was.rows : new Set(rows),
          away,
          beside,
        };
      });
    } else {
      reading.current = undefined;
      setLeft(undefined);
    }
  };

  /**
   * What grew under the newest is no scroll of the reader's, though the browser may tell of an older
   * scroll only then: they are at the newest still, and are brought there once the height is told.
   */
  const scrolled = () => {
    const { top, high } = stood.current;
    const box = area.current;
    const grew =
      held.current !== undefined &&
      box !== null &&
      box.scrollHeight > high &&
      Math.abs(box.scrollTop - top) <= NEAR;
    if (!grew) measure();
  };

  /** Brings the window to where it is held. */
  const toHeld = (box: HTMLElement) => {
    box.scrollTop = held.current === "end" ? endOf(box) : newestOf(box);
    stood.current = { top: box.scrollTop, high: box.scrollHeight };
  };

  /** What is read is put back where it was; with `ofWindow` the row whose window is in sight, if any. */
  const keepReading = (ofWindow = false) => {
    const was = ofWindow ? (inner.current ?? reading.current) : reading.current;
    if (area.current === null || was?.row.isConnected !== true) return;
    const { top } = area.current.getBoundingClientRect();
    area.current.scrollTop +=
      was.row.getBoundingClientRect().top - top - was.top;
  };

  return { left, setLeft, held, measure, scrolled, toHeld, keepReading };
}
