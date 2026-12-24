/**
 * Whether the sidebar is collapsed to a rail of icons: what the reader chose, which this browser
 * remembers. In a narrow window it is a rail until it is opened there, and that is not remembered:
 * it says nothing about a wide one.
 */
import { useEffect, useState } from "react";
import type { OpenStorage } from "../theme/mode.ts";

const KEY = "ofs-app-rail";

/** In pixels; docs/design/ui-transition.md, question 9. */
const NARROW = 1100;

function remembered(open: OpenStorage): boolean {
  try {
    return open().getItem(KEY) === "true";
  } catch {
    return false;
  }
}

function remember(rail: boolean, open: OpenStorage): void {
  try {
    open().setItem(KEY, String(rail));
  } catch {
    // The choice holds until the page is closed.
  }
}

/** Under it the opened sidebar lies over the page: the width that sets `--ofs-phone`. */
const PHONE = 640;

/** Whether the sidebar is a rail, and what turns it. On a phone it is one again at a new `path`. */
export function useRail(
  open: OpenStorage,
  path: string,
): readonly [rail: boolean, turn: () => void] {
  const [chosen, setChosen] = useState(() => remembered(open));
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW);
  const [openedNarrow, setOpenedNarrow] = useState(false);
  const [at, setAt] = useState(path);
  if (at !== path) {
    setAt(path);
    if (window.innerWidth < PHONE) setOpenedNarrow(false);
  }
  useEffect(() => {
    const measure = () => {
      const next = window.innerWidth < NARROW;
      setNarrow(next);
      if (!next) setOpenedNarrow(false);
    };
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const turn = () => {
    if (narrow) return setOpenedNarrow(!openedNarrow);
    remember(!chosen, open);
    setChosen(!chosen);
  };
  return [narrow ? !openedNarrow : chosen, turn];
}
