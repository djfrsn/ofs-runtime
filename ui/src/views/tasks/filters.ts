/**
 * The filters of the task list, read from and written to the address: `factory`, `status`, `stage`, `q`, `ids` (comma-separated), `view=board` and
 * `sort=finished`. Pure, so the rules are tested on their own. The free text `q` matches the
 * task's ticket key as well as its id, request, factory, stage and status.
 */
import type { TaskRowView } from "../../../../src/ui/server/api-types.ts";

/** How the list is ordered: newest created first, or newest finished first. */
export type Sort = "created" | "finished";

export type Layout = "list" | "board";

export interface Filters {
  readonly factory: string;
  readonly status: string;
  readonly stage: string;
  readonly q: string;
  /** Exactly these task ids: how a number of the Numbers view links to the tasks behind it. */
  readonly ids: readonly string[];
  readonly layout: Layout;
  readonly sort: Sort;
}

export function readFilters(query: URLSearchParams): Filters {
  return {
    factory: query.get("factory") ?? "",
    status: query.get("status") ?? "",
    stage: query.get("stage") ?? "",
    q: query.get("q") ?? "",
    ids: (query.get("ids") ?? "").split(",").filter((id) => id !== ""),
    layout: query.get("view") === "board" ? "board" : "list",
    sort: query.get("sort") === "finished" ? "finished" : "created",
  };
}

/** The address of the list with these filters: `#/tasks` and only the parameters that are set. */
export function tasksAddress(filters: Filters): string {
  const query = new URLSearchParams();
  if (filters.factory !== "") query.set("factory", filters.factory);
  if (filters.status !== "") query.set("status", filters.status);
  if (filters.stage !== "") query.set("stage", filters.stage);
  if (filters.q !== "") query.set("q", filters.q);
  if (filters.ids.length > 0) query.set("ids", filters.ids.join(","));
  if (filters.layout === "board") query.set("view", "board");
  if (filters.sort !== "created") query.set("sort", filters.sort);
  const text = query.toString();
  return text === "" ? "#/tasks" : `#/tasks?${text}`;
}

function matchesText(task: TaskRowView, q: string): boolean {
  if (q === "") return true;
  // The ticket key is matched too: a person filters by the slice of the plan (`0.2.5-2`).
  const haystack =
    `${task.id} ${task.ticket ?? ""} ${task.title} ${task.factory.name} ${task.stage ?? ""} ${task.status}`.toLowerCase();
  return haystack.includes(q.toLowerCase());
}

export function matches(task: TaskRowView, filters: Filters): boolean {
  if (filters.ids.length > 0 && !filters.ids.includes(task.id)) return false;
  if (filters.factory !== "" && task.factory.id !== filters.factory) {
    return false;
  }
  if (filters.status !== "" && task.status !== filters.status) return false;
  if (filters.stage !== "" && (task.stage ?? "") !== filters.stage) {
    return false;
  }
  return matchesText(task, filters.q.trim());
}

function byCreated(a: TaskRowView, b: TaskRowView): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

function byFinished(a: TaskRowView, b: TaskRowView): number {
  if (a.finishedAt === undefined && b.finishedAt === undefined) {
    return byCreated(a, b);
  }
  if (a.finishedAt === undefined) return 1;
  if (b.finishedAt === undefined) return -1;
  return b.finishedAt.localeCompare(a.finishedAt) || byCreated(a, b);
}

/**
 * The rows in their order. By `finished`, newest first; a task that has not finished has no
 * time, so it comes after every task that has, in the default order.
 */
export function sortRows(
  rows: readonly TaskRowView[],
  sort: Sort,
): TaskRowView[] {
  return rows.toSorted(sort === "finished" ? byFinished : byCreated);
}
