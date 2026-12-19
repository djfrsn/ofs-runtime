/**
 * The page's addresses. They are the current page's exactly, so every link and bookmark keeps
 * working: `#/`, `#/tasks`, `#/task/<id>` (and `#/task/<id>/e-<event-id>`), `#/inbox`,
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

type AddressListener = (route: Route) => void;

const inPlaceListeners = new Set<AddressListener>();

/**
 * Writes an address in place of the current one (`#/numbers?range=30d`): no history entry, so
 * Back leaves the view rather than stepping through its controls, and no `hashchange`, so the
 * view stays as it is. Those who follow the address (`onAddressChange`) are told. Nothing happens
 * when the address is already this one.
 */
export function replaceAddress(hash: string): void {
  if (window.location.hash === hash) return;
  window.history.replaceState(null, "", hash);
  const route = currentRoute();
  for (const listener of inPlaceListeners) listener(route);
}

/**
 * Follows the address: called with its route on every change, whether from outside (a link,
 * Back, Forward: a `hashchange`) or written in place by `replaceAddress`. A view's own route
 * (from `app.tsx`) follows `hashchange` only. Returns the function that stops following.
 */
export function onAddressChange(listener: AddressListener): () => void {
  // One entry per call, so following twice and stopping once leaves the other following.
  const onHash = () => listener(currentRoute());
  const inPlace: AddressListener = (route) => listener(route);
  window.addEventListener("hashchange", onHash);
  inPlaceListeners.add(inPlace);
  return () => {
    window.removeEventListener("hashchange", onHash);
    inPlaceListeners.delete(inPlace);
  };
}
