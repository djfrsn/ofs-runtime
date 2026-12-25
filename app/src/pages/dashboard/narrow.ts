/** Whether the window is narrower than a page needs: for what stands beside a name, or its own width. */
import { useSyncExternalStore } from "react";

/** In pixels. */
const NARROW = 900;

function onResize(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

export const useNarrow = (under = NARROW) =>
  useSyncExternalStore(onResize, () => window.innerWidth < under);
