/**
 * Whether the tasks are shown as a list or as a board, and whether the board has the finished ones
 * too. This browser remembers both, for every factory; an address with `view=` says how the tasks
 * are shown at that visit, and changes nothing that is remembered.
 */
import type { OpenStorage } from "../../theme/mode.ts";

export const VIEWS = ["list", "board"] as const;

export type View = (typeof VIEWS)[number];

const VIEW_KEY = "ofs-app-tasks-view";
const FINISHED_KEY = "ofs-app-tasks-finished";

const known = (word: string | null) => VIEWS.find((view) => view === word);

/** The view an address asks for. */
export const viewIn = (search: string): View | undefined =>
  known(new URLSearchParams(search).get("view"));

/** The search part of an address with that view, or with none. */
export function withView(search: string, view: View | undefined): string {
  const query = new URLSearchParams(search);
  query.delete("view");
  if (view !== undefined) query.set("view", view);
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}

/** A browser that blocks storage throws where it is only named. */
function kept(open: OpenStorage, key: string): string | null {
  try {
    return open().getItem(key);
  } catch {
    return null;
  }
}

/** Whether the browser took it. */
function keep(open: OpenStorage, key: string, value: string): boolean {
  try {
    open().setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** The list, where the browser remembers nothing. */
export const rememberedView = (open: OpenStorage): View =>
  known(kept(open, VIEW_KEY)) ?? "list";

export const rememberView = (open: OpenStorage, view: View): boolean =>
  keep(open, VIEW_KEY, view);

export const rememberedFinished = (open: OpenStorage): boolean =>
  kept(open, FINISHED_KEY) === "true";

export const rememberFinished = (open: OpenStorage, shown: boolean): boolean =>
  keep(open, FINISHED_KEY, String(shown));
