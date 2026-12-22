/** How many cards stand in a row. By the window and not by the page, whose sidebar folds at one of these. */
import { useSyncExternalStore } from "react";

/** In pixels: from here on two, and three. */
const TWO = 700;
const THREE = 1100;

function columns(): number {
  if (window.innerWidth >= THREE) return 3;
  return window.innerWidth >= TWO ? 2 : 1;
}

function onResize(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

export const useColumns = () => useSyncExternalStore(onResize, columns);
