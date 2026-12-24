/**
 * The addresses of the control room: `/<factory>/<page>`, and deeper for a task and its event, or
 * for what a page names of its own (`/<factory>/<page>/<part>…`).
 * And those of the page before it, which were hashes (`#/task/<id>`), each with the address that has
 * taken its place.
 */
import type { Named } from "../data/reads.ts";

/** The pages of a factory, by the word that stands in their address. */
export const PAGES = [
  "dashboard",
  "inbox",
  "tasks",
  "all-tasks",
  "blueprint",
  "workers",
  "automations",
  "metrics",
  "benchmarks",
  "scorers",
  "improvement",
  "definition",
  "settings",
  "new-task",
] as const;

export type PageId = (typeof PAGES)[number];

interface PagePlace {
  readonly kind: "page";
  readonly factory: string;
  readonly page: PageId;
  readonly task?: string;
  readonly event?: string;
  /** The parts after the page's own, for a page that reads them; never with a task. */
  readonly rest?: readonly string[];
}

/** What an address names. */
export type Place =
  /** `/`, which names no factory. */
  | { readonly kind: "start"; readonly hash: string }
  | PagePlace
  /** A plugin's view that attaches to `page`, by its id (`example.qa/quality`). */
  | { readonly kind: "view"; readonly factory: string; readonly view: string }
  /** Nothing. The factory is the one it begins with, which may be none either. */
  | { readonly kind: "unknown"; readonly factory: string | undefined };

/** Stands for the control room's own origin while an address is read. */
const HERE = "http://control-room.invalid";

function decoded(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** A path from its names, each encoded. */
const pathOf = (...names: readonly string[]) =>
  `/${names.map(encodeURIComponent).join("/")}`;

export const pageAddress = (
  factory: string,
  page: PageId,
  ...rest: readonly string[]
) => pathOf(factory, page, ...rest);

/** Where a factory is entered. */
export const homeAddress = (factory: string) =>
  pageAddress(factory, "dashboard");

export const taskAddress = (factory: string, task: string, event?: string) =>
  event === undefined
    ? pathOf(factory, "tasks", task)
    : pathOf(factory, "tasks", task, "events", event);

/** A view's id is `<plugin>/<name>`, and its address has one name more for it. */
export const viewAddress = (factory: string, view: string) =>
  pathOf(factory, "views", ...view.split("/"));

/** The tasks page with a task open, or with one of its events. */
function taskPlace(
  factory: string,
  rest: readonly string[],
): PagePlace | undefined {
  const [task, events, event] = rest;
  const place = { kind: "page", factory, page: "tasks" } as const;
  if (task === undefined) return undefined;
  if (rest.length === 1) return { ...place, task };
  if (rest.length === 3 && events === "events" && event !== undefined)
    return { ...place, task, event };
  return undefined;
}

function placeIn(factory: string, rest: readonly string[]): Place {
  const [name = "dashboard", ...deeper] = rest;
  const unknown = { kind: "unknown", factory } as const;
  if (name === "views" && deeper.length === 2)
    return { kind: "view", factory, view: deeper.join("/") };
  const page = PAGES.find((id) => id === name);
  if (page === undefined) return unknown;
  if (deeper.length === 0) return { kind: "page", factory, page };
  if (page === "tasks") return taskPlace(factory, deeper) ?? unknown;
  return { kind: "page", factory, page, rest: deeper };
}

/** What `address` names: a path, with its search and its hash. */
export function readAddress(address: string): Place {
  const { pathname, hash } = new URL(address, HERE);
  const names = pathname.split("/").filter((name) => name !== "");
  const [factory, ...rest] = names.map(decoded);
  if (factory === undefined) return { kind: "start", hash };
  return placeIn(factory, rest);
}

/** Where an old address leads, as far as it says so itself. */
export type OldPlace =
  /** The kit of the old page: the workbench. */
  | { readonly kind: "workbench" }
  | {
      readonly kind: "page";
      readonly page: PageId;
      /** The factory it names. */
      readonly factory: string | undefined;
      /** What it names that is of one factory, when it does not name the factory. */
      readonly of: Named | undefined;
      /** The task it opens, and the event of it. */
      readonly task: string | undefined;
      readonly event: string | undefined;
      /** What it asks of the page, as it stood there. */
      readonly query: string;
    };

const OLD_PAGES: ReadonlyMap<string, PageId> = new Map([
  ["", "dashboard"],
  ["tasks", "tasks"],
  ["task", "tasks"],
  ["inbox", "inbox"],
  ["factory", "blueprint"],
  ["numbers", "metrics"],
  ["measure", "benchmarks"],
  ["improve", "improvement"],
]);

/** Old pages that were of every factory until the address named one, and where that is now. */
const OLD_OF_ALL: ReadonlyMap<string, PageId> = new Map([
  ["tasks", "all-tasks"],
  ["inbox", "dashboard"],
]);

/** The names after the first one that each old address may have. */
const OLD_DEPTH: ReadonlyMap<string, readonly number[]> = new Map([
  ["task", [1, 2]],
  ["factory", [0, 1]],
]);

/** What an old address names that is of a factory: its task, its run, the tasks of its list. */
function namedBy(
  name: string,
  id: string | undefined,
  query: URLSearchParams,
): Named | undefined {
  const listed = name === "task" ? [id ?? ""] : query.get("ids")?.split(",");
  const ids = (listed ?? []).filter((one) => one !== "");
  if (ids.length > 0) return { kind: "tasks", ids };
  const run = name === "measure" ? query.get("run") : null;
  return run ? { kind: "run", ids: [run] } : undefined;
}

/** The page an old one is now: of every factory where the old address named none. */
const pageOf = (name: string, ofAll: boolean): PageId | undefined =>
  (ofAll ? OLD_OF_ALL.get(name) : undefined) ?? OLD_PAGES.get(name);

/** Whether an old page had an address with these names after its own. */
function wasAddress(name: string, rest: readonly string[]): boolean {
  const [, event] = rest;
  return (
    (OLD_DEPTH.get(name) ?? [0]).includes(rest.length) &&
    !rest.includes("") &&
    (event === undefined || /^e-./.test(event))
  );
}

const searchOf = (query: URLSearchParams) =>
  query.size === 0 ? "" : `?${query.toString()}`;

/** Reads the hash of an old address (`#/tasks?status=failed`); undefined for one that never was. */
export function readOldAddress(hash: string): OldPlace | undefined {
  const [path = "", search = ""] = hash.replace(/^#/, "").split(/\?(.*)/s);
  if (path !== "" && !path.startsWith("/")) return undefined;
  const [name = "", ...rest] = path.slice(1).split("/").map(decoded);
  if (name === "kit" && rest.length === 0) return { kind: "workbench" };
  const [id, event] = rest;
  const query = new URLSearchParams(search);
  const factory = (name === "factory" ? id : query.get("factory")) || undefined;
  query.delete("factory");
  const of = namedBy(name, id, query);
  const page = pageOf(name, factory === undefined && of === undefined);
  if (page === undefined || !wasAddress(name, rest)) return undefined;
  return {
    kind: "page",
    page,
    factory,
    of,
    task: name === "task" ? id : undefined,
    event: event?.slice("e-".length),
    query: searchOf(query),
  };
}

/** The new address of an old one, once its factory is known. */
export function newAddress(
  { page, task, event, query }: Extract<OldPlace, { kind: "page" }>,
  factory: string,
): string {
  const path =
    task === undefined
      ? pageAddress(factory, page)
      : taskAddress(factory, task, event);
  return path + query;
}
