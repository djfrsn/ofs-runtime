/** Rows that stay where they are while the reader is at them. */
import { type FocusEvent, useEffect, useState } from "react";

/** For an element: while the reader is at it, no row comes or goes. */
interface Hold {
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
  readonly onFocus: (event: FocusEvent) => void;
  readonly onBlur: (event: FocusEvent) => void;
}

interface Still<Row> {
  readonly rows: readonly Row[];
  /** How many rows came, went or have another place, and are not shown so yet. */
  readonly waiting: number;
  /** Whether the reader is at them now: what stands around the rows holds still with them. */
  readonly held: boolean;
  readonly hold: Hold;
}

interface Kept<Row> {
  readonly rows: readonly Row[];
  readonly asked: string;
}

/**
 * While the pointer or the keyboard is at an element with `hold`, no row is added, none is taken
 * away and none changes its place, so nothing moves away under the reader; what a row says is still
 * kept current. The rest is shown when the reader leaves. What the reader asks for is shown at
 * once: `asked` names it (the filters), and a new one is never held back. `rows` must be the same
 * array until they change. Where a row has a place besides its order, `inPlace` gives the row as it
 * is now where it stood before, and the row itself when it has not moved.
 */
export function useStill<Row extends { readonly id: string }>(
  rows: readonly Row[],
  asked: string,
  inPlace: (now: Row, was: Row) => Row = (now) => now,
): Still<Row> {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [kept, setKept] = useState<Kept<Row>>({ rows, asked });
  const still =
    (pointed || focused) && kept.rows.length > 0 && kept.asked === asked;
  // During the render, so the new rows are drawn at once and not one frame later.
  if (!still && (kept.rows !== rows || kept.asked !== asked))
    setKept({ rows, asked });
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
  if (!still) return { rows, waiting: 0, held: false, hold };
  const now = new Map(rows.map((row) => [row.id, row]));
  const here = new Set(kept.rows.map(({ id }) => id));
  const came = rows.filter(({ id }) => !here.has(id)).length;
  const went = kept.rows.filter(({ id }) => !now.has(id)).length;
  const shown = kept.rows.map((was) => {
    const is = now.get(was.id);
    return is === undefined ? was : inPlace(is, was);
  });
  const moved = shown.filter((row) => {
    const is = now.get(row.id);
    return is !== undefined && is !== row;
  }).length;
  return {
    rows: shown,
    waiting: came + went + moved,
    held: true,
    hold,
  };
}
