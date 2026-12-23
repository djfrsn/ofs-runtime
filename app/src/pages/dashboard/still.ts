/** Rows that stay where they are while the reader is at them, or at what stands under them. */
import { type FocusEvent, useEffect, useState } from "react";
import type { LinkRow } from "../../kit/link-list.tsx";

/** For an element: while the reader is at it, no row comes or goes. */
export interface Hold {
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
  readonly onFocus: (event: FocusEvent) => void;
  readonly onBlur: (event: FocusEvent) => void;
}

interface Still {
  readonly rows: readonly LinkRow[];
  /** How many rows came or went and are not shown so yet. */
  readonly waiting: number;
  readonly hold: Hold;
}

/**
 * While the pointer or the keyboard is at an element with `hold`, no row is added and none is taken
 * away, so nothing moves away under it; what a row says is still kept current. The rest is shown
 * when the reader leaves. `rows` must be the same array until they change.
 */
export function useStill(rows: readonly LinkRow[]): Still {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [kept, setKept] = useState(rows);
  // The line that says there are none is as high as the first row that takes its place.
  const still = (pointed || focused) && kept.length > 0;
  // During the render, so the new rows are drawn at once and not one frame later.
  if (!still && kept !== rows) setKept(rows);
  // An element that is taken away while it has the focus reports no blur.
  useEffect(() => {
    if (focused && document.activeElement === document.body) setFocused(false);
  }, [focused, rows]);

  const hold = {
    onPointerEnter: () => setPointed(true),
    onPointerLeave: () => setPointed(false),
    // A click leaves the focus where it was: the reader is there only by the keyboard.
    onFocus: ({ target }: FocusEvent) =>
      setFocused(target.matches(":focus-visible")),
    // Also said when the focus goes from one row to the next, and the page is drawn between the two.
    onBlur: ({ currentTarget, relatedTarget }: FocusEvent) => {
      if (!currentTarget.contains(relatedTarget)) setFocused(false);
    },
  };
  if (!still) return { rows, waiting: 0, hold };
  const now = new Map(rows.map((row) => [row.id, row]));
  const here = new Set(kept.map(({ id }) => id));
  const came = rows.filter(({ id }) => !here.has(id)).length;
  const went = kept.filter(({ id }) => !now.has(id)).length;
  return {
    rows: kept.map((row) => now.get(row.id) ?? row),
    waiting: came + went,
    hold,
  };
}
