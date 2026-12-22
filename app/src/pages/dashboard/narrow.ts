/** Whether the window is too narrow for two cards beside each other. */
import { useSyncExternalStore } from "react";

/** In pixels. */
const NARROW = 900;

const isNarrow = () => window.innerWidth < NARROW;

function onResize(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

export const useNarrow = () => useSyncExternalStore(onResize, isNarrow);
