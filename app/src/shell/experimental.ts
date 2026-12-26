/**
 * The experimental features, and whether this browser shows them (docs/ui.md, "Experimental
 * features"). They work and are not finished, so they are out of sight until a person switches them
 * on in Settings, App. `EXPERIMENTAL` is the one list of them: whatever is drawn for one of them
 * asks `useShows` with the id of its page, so a page that is taken off the list is shown everywhere.
 */
import { useSyncExternalStore } from "react";
import type { OpenStorage } from "../theme/mode.ts";
import { type PageId, pageAddress } from "./address.ts";
import { useServices } from "./services.ts";

export const EXPERIMENTAL: readonly PageId[] = [
  "scorers",
  "benchmarks",
  "improvement",
];

export const isExperimental = (page: string) =>
  EXPERIMENTAL.some((one) => one === page);

/** Where the switch is (`pages/settings/app.tsx`). */
export const switchAddress = (factory: string) =>
  pageAddress(factory, "settings", "app", "experimental");

const KEY = "ofs-app-experimental";

/** The choice made in a browser that keeps nothing: it holds until the page is closed. */
const unkept = new WeakMap<OpenStorage, boolean>();

/** Whether they are switched on in this browser; they are off until a person has done so. */
export function experimentalOn(open: OpenStorage): boolean {
  const chosen = unkept.get(open);
  if (chosen !== undefined) return chosen;
  try {
    return open().getItem(KEY) === "on";
  } catch {
    return false;
  }
}

/** The storage tells this tab nothing of what it writes itself: who draws the choice is told here. */
const listeners = new Set<() => void>();

export function switchExperimental(open: OpenStorage, on: boolean): void {
  try {
    open().setItem(KEY, on ? "on" : "off");
    unkept.delete(open);
  } catch {
    unkept.set(open, on);
  }
  for (const listener of listeners) listener();
}

function follow(changed: () => void) {
  listeners.add(changed);
  // What another tab of the browser writes.
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** Whether they are switched on, drawn again at each change. */
export function useExperimentalOn(): boolean {
  const { openStorage } = useServices();
  return useSyncExternalStore(follow, () => experimentalOn(openStorage));
}

/** Says of a page, and of what belongs to its feature elsewhere, whether it is shown. */
export type Shows = (page: PageId) => boolean;

export function useShows(): Shows {
  const on = useExperimentalOn();
  return (page) => on || !isExperimental(page);
}
