/** Whether the window is too narrow for what stands beside a name to stay beside it. */
import { useSyncExternalStore } from "react";

/** In pixels. */
const NARROW = 900;

const isNarrow = () => window.innerWidth < NARROW;

function onResize(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

export const useNarrow = () => useSyncExternalStore(onResize, isNarrow);
