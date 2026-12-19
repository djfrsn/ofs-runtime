/**
 * The page's addresses. They have not changed since the first page, so every link and bookmark
 * keeps working: `#/`, `#/tasks`, `#/task/<id>` (and `#/task/<id>/e-<event-id>`), `#/inbox`,
 * `#/factory` (and `#/factory/<id>`), `#/numbers`, `#/measure`, `#/improve`, each with the query
 * parameters it had. `#/kit` is new: the component kit in every state, for theme authors.
 */

export type ViewId =
  | "overview"
  | "tasks"
  | "task"
  | "inbox"
  | "factory"
  | "numbers"
  | "measure"
  | "improve"
  | "kit";

export interface Route {
  readonly view: ViewId | null;
  /** The address as given, without the `#`: shown on a page that does not exist. */
  readonly path: string;
  /** The task or factory the address names, if it names one. */
  readonly id: string | null;
  /** The event of `#/task/<id>/e-<event-id>`, with its `e-`. */
  readonly eventId: string | null;
  readonly query: URLSearchParams;
}

interface Pattern {
  readonly view: ViewId;
  readonly pattern: RegExp;
}

const PATTERNS: readonly Pattern[] = [
  { view: "overview", pattern: /^\/$/ },
  { view: "tasks", pattern: /^\/tasks$/ },
  { view: "task", pattern: /^\/task\/(?<id>[^/]+)(?:\/(?<event>e-[^/]+))?$/ },
  { view: "inbox", pattern: /^\/inbox$/ },
  { view: "factory", pattern: /^\/factory(?:\/(?<id>[^/]+))?$/ },
  { view: "numbers", pattern: /^\/numbers$/ },
  { view: "measure", pattern: /^\/measure$/ },
  { view: "improve", pattern: /^\/improve$/ },
  { view: "kit", pattern: /^\/kit$/ },
];

function decoded(part: string | undefined): string | null {
  if (part === undefined) return null;
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The route of a location hash (`#/task/t-1?x=y`). An empty hash is the overview. */
export function parseRoute(hash: string): Route {
  const address = hash.replace(/^#/, "");
  const cut = address.indexOf("?");
  const rawPath = cut < 0 ? address : address.slice(0, cut);
  const path = rawPath === "" ? "/" : rawPath;
  const query = new URLSearchParams(cut < 0 ? "" : address.slice(cut + 1));
  for (const { view, pattern } of PATTERNS) {
    const match = pattern.exec(path);
    if (match === null) continue;
    return {
      view,
      path: address,
      id: decoded(match.groups?.["id"]),
      eventId: decoded(match.groups?.["event"]),
      query,
    };
  }
  return { view: null, path: address, id: null, eventId: null, query };
}

export interface NavEntry {
  readonly view: ViewId;
  readonly label: string;
  readonly href: string;
  readonly icon:
    | "dot"
    | "list"
    | "inbox"
    | "map"
    | "numbers"
    | "measure"
    | "improve";
}

/** The navigation, in order. The task page has no entry of its own: it belongs to Tasks. */
export const NAV: readonly NavEntry[] = [
  { view: "overview", label: "Overview", href: "#/", icon: "dot" },
  { view: "tasks", label: "Tasks", href: "#/tasks", icon: "list" },
  { view: "inbox", label: "Inbox", href: "#/inbox", icon: "inbox" },
  { view: "factory", label: "Map", href: "#/factory", icon: "map" },
  { view: "numbers", label: "Numbers", href: "#/numbers", icon: "numbers" },
  { view: "measure", label: "Measure", href: "#/measure", icon: "measure" },
  { view: "improve", label: "Improve", href: "#/improve", icon: "improve" },
];

/** The navigation entry a view is shown under. */
export function navGroup(view: ViewId | null): ViewId | null {
  return view === "task" ? "tasks" : view;
}

const TITLES = {
  overview: "Overview",
  tasks: "Tasks",
  task: "Task",
  inbox: "Inbox",
  factory: "Map",
  numbers: "Numbers",
  measure: "Measure",
  improve: "Improve",
  kit: "Kit",
} satisfies { readonly [V in ViewId]: string };

export function viewTitle(view: ViewId | null): string {
  return view === null ? "Not found" : TITLES[view];
}

/** The route of the address as it is now, including what a view wrote in place. */
export function currentRoute(): Route {
  return parseRoute(window.location.hash);
}

/**
 * Writes an address in place of the current one (`#/numbers?range=30d`) for the view `view`: no
 * history entry, so Back leaves the view rather than stepping through its controls, and no
 * `hashchange`, so the view stays as it is and nobody is told (the view that writes already
 * knows). Views use this, never `history.replaceState` themselves.
 *
 * A write that comes late (after the view's data loaded) must not take a person back to where
 * they were: nothing is written when the address no longer names `view`, or names another task
 * or factory than the one written (the person moved on and the `hashchange` has not run yet).
 * Nothing happens either when the address is already this one. Returns whether it wrote.
 */
export function replaceAddress(view: ViewId, hash: string): boolean {
  const now = window.location.hash;
  if (now === hash) return false;
  const current = parseRoute(now);
  if (current.view !== view) return false;
  if (current.id !== null && parseRoute(hash).id !== current.id) return false;
  window.history.replaceState(null, "", hash);
  return true;
}

/**
 * Follows changes of the address from outside the view (a link, Back, Forward: a `hashchange`),
 * with the route of the address as it is then, so a view whose route did not change (it wrote
 * the address itself, and a link leads back to the route's own address) still hears it. A write
 * by `replaceAddress` is not heard: the field a person is typing in is not set again under them.
 * Returns the function that stops following.
 */
export function onAddressChange(listener: (route: Route) => void): () => void {
  const onHash = () => listener(currentRoute());
  window.addEventListener("hashchange", onHash);
  return () => window.removeEventListener("hashchange", onHash);
}
