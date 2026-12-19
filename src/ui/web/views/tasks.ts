/**
 * Tasks (`#/tasks`): every task of every factory as a list or a board by stage, with filters
 * (factory, status, stage, free text; `/` focuses the text filter). `?ids=t-a,t-b` narrows the
 * list to exactly those tasks: that is how each number of the Numbers view links to the tasks
 * behind it. Long lists render in pages of rows as they scroll into view.
 */
import { getJson } from "../api.js";
import type {
  TaskRowView,
  TasksResponse,
  TaskStatus,
} from "../../server/api-types.js";
import { h, keepFocus, replace } from "../dom.js";
import { age, plural, stamp, STATUS_LABEL, statusMeaning } from "../format.js";
import { icon } from "../icons.js";
import { route, type View, type ViewContext } from "../view.js";
import {
  costCell,
  empty,
  errorBox,
  runningWithoutRuntime,
  statusBadge,
} from "../widgets.js";

const PAGE = 120;
const BOARD_CARDS = 40;

/** How the list is ordered: newest created first, or newest finished first (`?sort=finished`). */
type Sort = "created" | "finished";

interface Filters {
  factory: string;
  status: string;
  stage: string;
  q: string;
  /** Exactly these task ids, in `?ids=t-a,t-b`: how the Numbers view links to the tasks behind a number. */
  ids: string[];
  mode: "list" | "board";
  sort: Sort;
}

function readFilters(query: string): Filters {
  const p = new URLSearchParams(query);
  return {
    factory: p.get("factory") ?? "",
    status: p.get("status") ?? "",
    stage: p.get("stage") ?? "",
    q: p.get("q") ?? "",
    ids: (p.get("ids") ?? "").split(",").filter((id) => id !== ""),
    mode: p.get("view") === "board" ? "board" : "list",
    sort: p.get("sort") === "finished" ? "finished" : "created",
  };
}

function writeFilters(f: Filters): void {
  const p = new URLSearchParams();
  if (f.factory) p.set("factory", f.factory);
  if (f.status) p.set("status", f.status);
  if (f.stage) p.set("stage", f.stage);
  if (f.q) p.set("q", f.q);
  if (f.ids.length > 0) p.set("ids", f.ids.join(","));
  if (f.mode === "board") p.set("view", "board");
  if (f.sort !== "created") p.set("sort", f.sort);
  const qs = p.toString();
  // replaceState does not fire hashchange: the view stays, only the address follows the filters.
  history.replaceState(null, "", `#/tasks${qs ? `?${qs}` : ""}`);
}

/**
 * The order of the rows. By `finished`, newest first; a task that has not finished has no time, so
 * it comes after every task that has, in the default order.
 */
function sortRows(rows: TaskRowView[], sort: Sort): TaskRowView[] {
  const byCreated = (a: TaskRowView, b: TaskRowView) =>
    b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
  if (sort !== "finished") return [...rows].sort(byCreated);
  return [...rows].sort((a, b) => {
    if (a.finishedAt === undefined && b.finishedAt === undefined)
      return byCreated(a, b);
    if (a.finishedAt === undefined) return 1;
    if (b.finishedAt === undefined) return -1;
    return b.finishedAt.localeCompare(a.finishedAt) || byCreated(a, b);
  });
}

function matches(t: TaskRowView, f: Filters): boolean {
  if (f.ids.length > 0 && !f.ids.includes(t.id)) return false;
  if (f.factory && t.factory.id !== f.factory) return false;
  if (f.status && t.status !== f.status) return false;
  if (f.stage && (t.stage ?? "") !== f.stage) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    if (
      !`${t.id} ${t.title} ${t.factory.name} ${t.stage ?? ""} ${t.status}`
        .toLowerCase()
        .includes(q)
    )
      return false;
  }
  return true;
}

function select(
  label: string,
  value: string,
  options: Array<[string, string]>,
  onChange: (v: string) => void,
): HTMLElement {
  const id = `f-${label.toLowerCase()}`;
  const el = h("select", { id, class: "select" });
  for (const [v, text] of options) {
    const o = h("option", {}, text);
    o.value = v;
    if (v === value) o.selected = true;
    el.appendChild(o);
  }
  el.addEventListener("change", () => onChange(el.value));
  return h(
    "label",
    { class: "field", for: id },
    h("span", { class: "field-label" }, label),
    el,
  );
}

function row(
  t: TaskRowView,
  now: string,
  options: { runtimeAlive: boolean; rework: string },
): HTMLElement {
  const link = `#/task/${t.id}`;
  const stale = runningWithoutRuntime(t.status, options.runtimeAlive);
  const badge = statusBadge(t.status, stale ? { stale: true } : {});
  return h(
    "tr",
    { class: `task-row row-${t.status}` },
    h(
      "td",
      { class: "c-status" },
      badge,
      h("span", { class: "status-meaning small" }, statusMeaning(t.status)),
    ),
    h(
      "td",
      { class: "c-id" },
      h(
        "a",
        { href: link, class: "mono row-link", "data-key": `task:${t.id}` },
        t.id,
      ),
    ),
    h(
      "td",
      { class: "c-title" },
      h(
        "a",
        {
          href: link,
          class: "title-link ellipsis",
          tabindex: -1,
          title: t.title,
        },
        t.title || "(empty request)",
      ),
      h("span", { class: "muted small factory-name" }, t.factory.name),
    ),
    h("td", { class: "c-stage mono small" }, t.stage ?? "—"),
    h(
      "td",
      { class: "c-num", title: `created ${t.createdAt}` },
      age(t.createdAt, now),
    ),
    h(
      "td",
      { class: "c-num", title: t.statusSince ? `since ${t.statusSince}` : "" },
      age(t.statusSince, now),
    ),
    h(
      "td",
      {
        class: "c-finished mono small",
        title:
          t.finishedAt !== undefined
            ? `the task's terminal event, ${age(t.finishedAt, now)} ago`
            : "this task has not finished",
      },
      t.finishedAt !== undefined ? stamp(t.finishedAt) : "",
    ),
    h("td", { class: "c-num c-cost" }, costCell(t.cost)),
    // A zero says what it counts: rejected outputs and retries are counted elsewhere, not here.
    h(
      "td",
      { class: `c-num${t.rework > 0 ? " rework" : ""}`, title: options.rework },
      t.rework > 0 ? [icon("kickback", 12), String(t.rework)] : "0",
    ),
  );
}

function listView(
  rows: TaskRowView[],
  now: string,
  signal: AbortSignal,
  shown: { n: number },
  options: {
    runtimeAlive: boolean;
    rework: string;
    sort: Sort;
    onSort: (sort: Sort) => void;
  },
): HTMLElement {
  const body = h("tbody", {});
  const byFinished = options.sort === "finished";
  const sortButton = h(
    "button",
    {
      type: "button",
      class: `sort-btn${byFinished ? " on" : ""}`,
      "data-key": "sort:finished",
      "aria-pressed": byFinished ? "true" : "false",
    },
    "Finished",
    icon("chevron", 11),
  );
  sortButton.addEventListener("click", () =>
    options.onSort(byFinished ? "created" : "finished"),
  );
  const table = h(
    "table",
    { class: "task-table" },
    h("caption", { class: "sr-only" }, "Tasks"),
    h(
      "thead",
      {},
      h(
        "tr",
        {},
        h("th", { class: "c-status" }, "Status"),
        h("th", { class: "c-id" }, "Task"),
        h("th", { class: "c-title" }, "Request"),
        h("th", { class: "c-stage" }, "Stage"),
        h(
          "th",
          { class: "c-num", title: "Time since the task was created" },
          "Age",
        ),
        h(
          "th",
          { class: "c-num", title: "Time in the current status" },
          "In status",
        ),
        h(
          "th",
          {
            class: "c-finished",
            title:
              "When the task’s terminal event was written (empty while it has not finished). Sorts the list, newest first.",
            ...(byFinished ? { "aria-sort": "descending" } : {}),
          },
          sortButton,
        ),
        h(
          "th",
          { class: "c-num c-cost", title: "Cost the agents reported" },
          "Cost",
        ),
        h("th", { class: "c-num", title: options.rework }, "Rework"),
      ),
    ),
    body,
  );
  const sentinel = h("div", { class: "sentinel", "aria-hidden": "true" });
  const more = h("p", { class: "muted small list-foot" });
  let done = 0;
  const addPage = () => {
    const target = Math.min(rows.length, Math.max(done + PAGE, shown.n));
    const frag = document.createDocumentFragment();
    for (; done < target; done += 1)
      frag.appendChild(row(rows[done] as TaskRowView, now, options));
    body.appendChild(frag);
    shown.n = done;
    more.textContent =
      done < rows.length
        ? `Showing ${done} of ${rows.length}; more load as you scroll.`
        : plural(rows.length, "task");
  };
  addPage();
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting) && done < rows.length) addPage();
  });
  observer.observe(sentinel);
  signal.addEventListener("abort", () => observer.disconnect());
  // The legend states the one definition of rework the Numbers view uses too (docs/ui.md).
  return h(
    "div",
    { class: "table-wrap" },
    table,
    sentinel,
    more,
    h(
      "p",
      { class: "muted small list-legend" },
      h("strong", {}, "Rework: "),
      options.rework,
    ),
  );
}

function boardView(
  rows: TaskRowView[],
  stages: string[],
  now: string,
  runtimeAlive: boolean,
): HTMLElement {
  const columns = new Map<string, TaskRowView[]>();
  for (const s of stages) columns.set(s, []);
  for (const t of rows) {
    const key = t.stage ?? "";
    if (!columns.has(key)) columns.set(key, []);
    columns.get(key)?.push(t);
  }
  const board = h("div", {
    class: "board",
    role: "list",
    "aria-label": "Tasks by stage",
  });
  for (const [stage, tasks] of columns) {
    if (tasks.length === 0) continue;
    const col = h(
      "section",
      {
        class: "board-col",
        role: "listitem",
        "aria-label": `${stage || "not started"}: ${plural(tasks.length, "task")}`,
      },
      h(
        "h3",
        { class: "board-head" },
        h("span", { class: "mono" }, stage || "not started"),
        h("span", { class: "count-badge" }, String(tasks.length)),
      ),
    );
    for (const t of tasks.slice(0, BOARD_CARDS)) {
      col.appendChild(
        h(
          "a",
          {
            href: `#/task/${t.id}`,
            class: `board-card row-${t.status}`,
            "data-key": `card:${t.id}`,
          },
          h(
            "span",
            { class: "board-card-top" },
            statusBadge(
              t.status,
              runningWithoutRuntime(t.status, runtimeAlive)
                ? { stale: true }
                : {},
            ),
            h("span", { class: "mono small muted" }, t.id),
          ),
          h("span", { class: "board-title" }, t.title || "(empty request)"),
          h(
            "span",
            { class: "small muted" },
            `${t.factory.name} · ${age(t.statusSince, now)} in status${t.rework > 0 ? ` · rework ${t.rework}` : ""}`,
          ),
        ),
      );
    }
    if (tasks.length > BOARD_CARDS) {
      const p = new URLSearchParams({ stage });
      col.appendChild(
        h(
          "a",
          { href: `#/tasks?${p.toString()}`, class: "board-more" },
          `${tasks.length - BOARD_CARDS} more in the list`,
        ),
      );
    }
    board.appendChild(col);
  }
  return board;
}

export const tasksView: View = {
  id: "tasks",
  nav: { label: "Tasks", href: "#/tasks", icon: "list" },
  match: route(/^\/tasks(?:\?(?<query>.*))?$/),
  async render(ctx: ViewContext, params) {
    ctx.setTitle("Tasks");
    const filters = readFilters(params.query ?? "");
    let data: TasksResponse;
    try {
      data = await getJson<TasksResponse>("/api/tasks");
    } catch (error) {
      replace(
        ctx.main,
        errorBox(error instanceof Error ? error.message : String(error)),
      );
      return;
    }
    if (ctx.signal.aborted) return;
    const shown = { n: PAGE };
    const results = h("div", { class: "results" });
    const summary = h("p", {
      class: "muted small",
      role: "status",
      "aria-live": "polite",
    });
    // `?ids=` comes from a number of the Numbers view or a pattern of the Improve view: say so, and offer to drop it.
    const idsNote = h("p", { class: "muted small ids-note", hidden: true });
    const clearIds = h(
      "button",
      { type: "button", class: "btn-quiet", "data-key": "clear-ids" },
      "Show every task again",
    );
    clearIds.addEventListener("click", () => {
      filters.ids = [];
      shown.n = PAGE;
      paint();
    });

    const paint = () => {
      writeFilters(filters);
      const rows = sortRows(
        data.tasks.filter((t) => matches(t, filters)),
        filters.sort,
      );
      summary.textContent = `${rows.length} of ${plural(data.tasks.length, "task")}${filters.sort === "finished" ? ", newest finished first" : ""}`;
      idsNote.hidden = filters.ids.length === 0;
      if (filters.ids.length > 0)
        replace(
          idsNote,
          `These are the ${plural(filters.ids.length, "task")} behind one number or one pattern. `,
          clearIds,
        );
      else replace(idsNote);
      if (data.tasks.length === 0) {
        replace(
          results,
          empty(
            "No task yet",
            "Hand a factory some work; its tasks appear here as they run.",
            [
              'ofs run "<what you want done>"',
              'ofs run --detach "<request>"   # queue it for a runtime process',
            ],
          ),
        );
      } else if (rows.length === 0) {
        replace(
          results,
          empty(
            "No task matches these filters",
            "Change or clear the filters above.",
          ),
        );
      } else if (filters.mode === "board") {
        replace(
          results,
          boardView(rows, data.stages, data.now, data.runtimeAlive),
        );
      } else {
        replace(
          results,
          listView(rows, data.now, ctx.signal, shown, {
            runtimeAlive: data.runtimeAlive,
            rework: data.definitions.rework,
            sort: filters.sort,
            onSort: (sort) => {
              filters.sort = sort;
              shown.n = PAGE;
              paint();
            },
          }),
        );
      }
    };

    const text = h("input", {
      class: "filter-input",
      type: "search",
      id: "f-text",
      "aria-label": "Filter tasks by text",
      "data-filter": "tasks",
      title: "Press / to filter",
    });
    text.placeholder = "Filter by id, request, factory…   /";
    text.value = filters.q;
    let timer: number | undefined;
    text.addEventListener("input", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        filters.q = text.value.trim();
        shown.n = PAGE;
        paint();
      }, 80);
    });
    const modeButton = (mode: Filters["mode"], label: string) => {
      const b = h(
        "button",
        {
          type: "button",
          class: `seg${filters.mode === mode ? " on" : ""}`,
          "aria-pressed": filters.mode === mode ? "true" : "false",
        },
        icon(mode === "list" ? "list" : "board"),
        label,
      );
      b.addEventListener("click", () => {
        filters.mode = mode;
        for (const other of b.parentElement?.querySelectorAll(".seg") ?? []) {
          other.classList.toggle("on", other === b);
          other.setAttribute("aria-pressed", other === b ? "true" : "false");
        }
        paint();
      });
      return b;
    };
    const set = (key: "factory" | "status" | "stage") => (v: string) => {
      filters[key] = v;
      shown.n = PAGE;
      paint();
    };
    const toolbar = h(
      "div",
      { class: "toolbar", role: "search" },
      h(
        "label",
        { class: "field grow", for: "f-text" },
        h("span", { class: "field-label" }, "Filter"),
        text,
      ),
      select(
        "Factory",
        filters.factory,
        [
          ["", "All factories"],
          ...data.factories.map((f): [string, string] => [f.id, f.name]),
        ],
        set("factory"),
      ),
      select(
        "Status",
        filters.status,
        [
          ["", "All statuses"],
          ...(Object.keys(STATUS_LABEL) as TaskStatus[]).map(
            (s): [string, string] => [s, STATUS_LABEL[s]],
          ),
        ],
        set("status"),
      ),
      select(
        "Stage",
        filters.stage,
        [
          ["", "All stages"],
          ...data.stages.map((s): [string, string] => [s, s]),
        ],
        set("stage"),
      ),
      h(
        "div",
        { class: "segmented", role: "group", "aria-label": "Layout" },
        modeButton("list", "List"),
        modeButton("board", "Board"),
      ),
    );
    replace(
      ctx.main,
      h(
        "div",
        { class: "view-head" },
        h("h1", { class: "view-title" }, "Tasks"),
        summary,
      ),
      toolbar,
      idsNote,
      results,
    );
    paint();

    let pending = false;
    ctx.onAppend(() => {
      if (pending) return;
      pending = true;
      void getJson<TasksResponse>("/api/tasks")
        .then((next) => {
          if (ctx.signal.aborted) return;
          data = next;
          keepFocus(paint);
        })
        .catch(() => undefined)
        .finally(() => {
          pending = false;
        });
    });
  },
};
