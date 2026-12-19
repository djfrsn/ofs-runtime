/** The contract of a view. Each view is one module under `views/`, listed in `views/registry.ts`. */
import type { IconName } from "./icons.js";
import type { Live } from "./live.js";

export interface ViewContext {
  /** The view's area. Replace its children; never touch the shell outside it. */
  main: HTMLElement;
  live: Live;
  /** Sets the document title ("<title> · ofs control room"). */
  setTitle(title: string): void;
  /** Aborted when the person navigates away: stop timers, ignore late responses. */
  signal: AbortSignal;
  /** Subscribes to new events for as long as the view is shown. */
  onAppend(fn: Parameters<Live["onAppend"]>[0]): void;
}

export interface View {
  id: string;
  /**
   * Shown in the navigation when set. Views without it are reached by links (a task's page).
   * `count` is asked for when the page loads and after every new event; what it returns is shown
   * beside the label, and nothing is shown when it is 0 or the request fails. `countLabel` says
   * **what** the badge counts, in the plural ("open gates"): a bare number beside a view's name
   * says nothing about what it is a number of.
   */
  nav?: {
    label: string;
    href: string;
    icon: IconName;
    count?: () => Promise<number>;
    countLabel?: string;
  };
  /** The nav entry highlighted while this view is shown (default: its own). */
  navGroup?: string;
  /** Matches the route (the hash without `#`, e.g. `/task/t-abc123`); returns its parameters. */
  match(route: string): Record<string, string> | undefined;
  render(
    ctx: ViewContext,
    params: Record<string, string>,
  ): void | Promise<void>;
  /**
   * Optional: a new route of the same view (another event of the same task). Return true when
   * the view showed it in place; the page is then not rebuilt.
   */
  update?(params: Record<string, string>): boolean;
}

/** A route matcher from a pattern with named groups: `route(/^\/task\/(?<id>[^/]+)$/)`. */
export function route(
  pattern: RegExp,
): (path: string) => Record<string, string> | undefined {
  return (path) => {
    const m = pattern.exec(path);
    return m ? { ...(m.groups ?? {}) } : undefined;
  };
}
