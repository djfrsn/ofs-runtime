/**
 * Tasks (`#/tasks`): every task of every factory as a list or a board by stage, with filters
 * (factory, status, stage, free text; `/` focuses the text filter). The filters live in the
 * address (`?factory=`, `status=`, `stage=`, `q=`, `ids=`, `view=board`, `sort=finished`), so a
 * filtered list can be linked; changing one replaces the address rather than adding to the
 * history, as the current page does. `?ids=t-a,t-b` narrows the list to exactly those tasks and
 * says so. Follows the event feed: a new event reloads the list and keeps the reader's place.
 */
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { TasksResponse } from "../../../../src/ui/web/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { plural } from "../../format.ts";
import { parseRoute, type Route } from "../../shell/routes.ts";
import { ErrorBox } from "../../kit/alert.tsx";
import { ViewTitle } from "../../kit/text.tsx";
import {
  type Filters,
  matches,
  readFilters,
  sortRows,
  tasksAddress,
} from "./filters.ts";
import { IdsNote, TaskResults } from "./task-results.tsx";
import { Toolbar } from "./toolbar.tsx";
import { tasksSchema } from "./schema.ts";

/** How long typing rests before the list follows it. */
const TYPING_MS = 80;

/** `/` anywhere but in a field jumps to the text filter, as on the current page. */
function useSlashFocus(input: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement)
      ) {
        return;
      }
      const field = input.current;
      if (field === null) return;
      event.preventDefault();
      field.focus();
      field.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [input]);
}

/** Writes the address of these filters in place of the current one, without a new history entry. */
function writeAddress(filters: Filters): void {
  const address = tasksAddress(filters);
  if (window.location.hash !== address) {
    window.history.replaceState(null, "", address);
  }
}

/**
 * The filters: read from the address when the view opens and again whenever the address changes
 * from outside (a link, the back button). A change of a filter writes the address at once, in the
 * same step, so the address never lags behind or overwrites a newer one.
 */
function useFilters(route: Route) {
  const [filters, setFilters] = useState(() => readFilters(route.query));
  const [text, setText] = useState(filters.q);
  const current = useRef(filters);

  const change = useCallback((next: Filters) => {
    current.current = next;
    setFilters(next);
    writeAddress(next);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const now = parseRoute(window.location.hash);
      if (now.view !== "tasks") return;
      const next = readFilters(now.query);
      current.current = next;
      setFilters(next);
      setText(next.q);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const now = current.current;
      if (now.q !== text.trim()) change({ ...now, q: text.trim() });
    }, TYPING_MS);
    return () => clearTimeout(timer);
  }, [text, change]);

  return { filters, change, text, setText };
}

function Head(props: { readonly children?: string }) {
  return (
    <div
      data-slot="view-head"
      className="mb-md flex flex-wrap items-baseline gap-x-lg gap-y-xs"
    >
      <ViewTitle>Tasks</ViewTitle>
      <p
        role="status"
        aria-live="polite"
        data-slot="task-count"
        className="m-0 text-sm text-muted"
      >
        {props.children}
      </p>
    </div>
  );
}

function countLine(shown: number, total: number, filters: Filters): string {
  const order = filters.sort === "finished" ? ", newest finished first" : "";
  return `${shown} of ${plural(total, "task")}${order}`;
}

function Tasks(props: {
  readonly data: TasksResponse;
  readonly filters: Filters;
  readonly onFilters: (filters: Filters) => void;
  readonly text: string;
  readonly onText: (text: string) => void;
  readonly input: RefObject<HTMLInputElement | null>;
}) {
  const { data, filters } = props;
  const rows = sortRows(
    data.tasks.filter((task) => matches(task, filters)),
    filters.sort,
  );
  return (
    <>
      <Head>{countLine(rows.length, data.tasks.length, filters)}</Head>
      <Toolbar
        data={data}
        filters={filters}
        onFilters={props.onFilters}
        text={props.text}
        onText={props.onText}
        input={props.input}
      />
      {filters.ids.length > 0 ? (
        <IdsNote
          count={filters.ids.length}
          onClear={() => props.onFilters({ ...filters, ids: [] })}
        />
      ) : null}
      <TaskResults
        data={data}
        rows={rows}
        filters={filters}
        onFilters={props.onFilters}
      />
    </>
  );
}

export function TasksView(props: { readonly route: Route }) {
  const tasks = useResource("/api/tasks", tasksSchema);
  const { filters, change, text, setText } = useFilters(props.route);
  const input = useRef<HTMLInputElement>(null);
  useSlashFocus(input);
  switch (tasks.kind) {
    case "loading":
      return <Head>Loading the tasks…</Head>;
    case "failed":
      return (
        <>
          <Head />
          <ErrorBox
            title="The tasks could not be loaded"
            message={tasks.message}
          />
        </>
      );
    case "ready":
      return (
        <Tasks
          data={tasks.data}
          filters={filters}
          onFilters={change}
          text={text}
          onText={setText}
          input={input}
        />
      );
  }
}
