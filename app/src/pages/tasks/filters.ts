/**
 * What the list is narrowed and ordered by, read from the address and written to it, so that a
 * reload, a link and the way back all show the same list. The names are those of the page before
 * this one (`status`, `stage`, `q`, `ids`, `sort`), whose links lead here.
 */

/** The tabs: every task, or those of one state. */
export const TAB_IDS = [
  "all",
  "waiting_gate",
  "running",
  "queued",
  "held",
  "completed",
  "failed",
  "blocked",
  "cancelled",
] as const;

export type TabId = (typeof TAB_IDS)[number];

export const SORTS = [
  "newest",
  "oldest",
  "finished",
  "cost",
  "slowest",
  "stage",
] as const;

export type Sort = (typeof SORTS)[number];

/** Who finished the tasks of the tab Complete: all, the factory alone, or a person. */
export const FINISHERS = ["all", "factory", "hand"] as const;

export type Finisher = (typeof FINISHERS)[number];

export interface Filters {
  readonly tab: TabId;
  /** Narrows the tab Complete, and is `all` on every other. */
  readonly by: Finisher;
  /** The id of a factory, on the list of every factory; empty for all. */
  readonly factory: string;
  /** A stage's name; empty for all. */
  readonly stage: string;
  /** `manual`, or `by:<automation>`; empty for all. */
  readonly trigger: string;
  readonly q: string;
  /** Exactly these tasks: how a number elsewhere links to the tasks behind it. */
  readonly ids: readonly string[];
  readonly sort: Sort;
}

export const NO_FILTERS: Filters = {
  tab: "all",
  by: "all",
  factory: "",
  stage: "",
  trigger: "",
  q: "",
  ids: [],
  sort: "newest",
};

/** A task that waits to be run again is under way: the old page had a status for it alone. */
const OLD_STATUS: ReadonlyMap<string, TabId> = new Map([
  ["waiting_retry", "running"],
]);

/** A link of the old page that sorted by the time a task finished said `sort=finished` too. */
export function readFilters(search: string): Filters {
  const query = new URLSearchParams(search);
  const status = query.get("status") ?? "";
  const sort = query.get("sort") ?? "";
  const tab =
    TAB_IDS.find((id) => id === status) ?? OLD_STATUS.get(status) ?? "all";
  const by = tab === "completed" ? query.get("by") : null;
  return {
    tab,
    by: FINISHERS.find((id) => id === by) ?? "all",
    factory: query.get("factory") ?? "",
    stage: query.get("stage") ?? "",
    trigger: query.get("trigger") ?? "",
    q: query.get("q") ?? "",
    ids: (query.get("ids") ?? "").split(",").filter((id) => id !== ""),
    sort: SORTS.find((id) => id === sort) ?? "newest",
  };
}

/** The search part of the address with these filters: only what is set, in one order. */
export function filtersSearch(filters: Filters): string {
  const query = new URLSearchParams();
  if (filters.tab !== "all") query.set("status", filters.tab);
  if (filters.tab === "completed" && filters.by !== "all")
    query.set("by", filters.by);
  if (filters.factory !== "") query.set("factory", filters.factory);
  if (filters.stage !== "") query.set("stage", filters.stage);
  if (filters.trigger !== "") query.set("trigger", filters.trigger);
  if (filters.q !== "") query.set("q", filters.q);
  if (filters.ids.length > 0) query.set("ids", filters.ids.join(","));
  if (filters.sort !== "newest") query.set("sort", filters.sort);
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}

/** Whether anything but the tab narrows the list. */
export const narrowed = ({ factory, stage, trigger, q, ids }: Filters) =>
  factory !== "" ||
  stage !== "" ||
  trigger !== "" ||
  q.trim() !== "" ||
  ids.length > 0;
