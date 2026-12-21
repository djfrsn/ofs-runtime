/**
 * The task list as a table: the kit's `Table`, with the Finished header a button that sorts the
 * list, and rows that load in pages as the end of the table scrolls into view. The request is the
 * column that takes the room left; the table keeps it a useful width and scrolls inside its frame
 * when the page is narrower than that.
 */
import { useEffect, useState } from "react";
import type { TaskRowView } from "../../../../src/ui/server/api-types.ts";
import { ageOrDash, plural, stamp } from "../../format.ts";
import { cx } from "../../kit/cx.ts";
import { Icon } from "../../kit/icons.tsx";
import { type Column, Table } from "../../kit/table.tsx";
import { Verbatim } from "../../kit/text.tsx";
import type { Sort } from "./filters.ts";
import { CostCell, ReworkCell, StatusWithMeaning } from "./parts.tsx";

/** Rows drawn at first, and added each time the end of the table scrolls into view. */
export const PAGE = 120;

/**
 * How many rows are drawn: a page, and a page more whenever the sentinel under the table comes
 * into view. A new `resetKey` (other filters) starts again at one page; a reload keeps the count.
 */
function useShownRows(
  total: number,
  resetKey: string,
): readonly [number, (element: HTMLElement | null) => void] {
  const [shown, setShown] = useState({ key: resetKey, count: PAGE });
  const [sentinel, setSentinel] = useState<HTMLElement | null>(null);
  const count = shown.key === resetKey ? shown.count : PAGE;
  if (shown.key !== resetKey) setShown({ key: resetKey, count: PAGE });

  useEffect(() => {
    if (sentinel === null || count >= total) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setShown((now) => ({ key: now.key, count: now.count + PAGE }));
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel, count, total]);

  return [Math.min(count, total), setSentinel];
}

function SortButton(props: {
  readonly sort: Sort;
  readonly onSort: (sort: Sort) => void;
}) {
  const on = props.sort === "finished";
  return (
    <button
      type="button"
      data-slot="sort-button"
      aria-pressed={on}
      onClick={() => props.onSort(on ? "created" : "finished")}
      className={cx(
        "focus-ring inline-flex cursor-pointer items-center gap-3xs rounded-button frame-button border-transparent bg-transparent p-0 text-sm",
        on ? "font-bold text-ink" : "font-semibold text-ink-2",
      )}
    >
      Finished
      <Icon name="chevron" size={11} />
    </button>
  );
}

function RequestCell(props: {
  readonly task: TaskRowView;
  readonly link: string;
}) {
  const { task } = props;
  return (
    <>
      <a
        href={props.link}
        tabIndex={-1}
        title={task.title}
        className="block truncate no-underline hover:underline"
      >
        {task.title === "" ? "(empty request)" : task.title}
      </a>
      <span className="block text-sm text-muted">
        <Verbatim>{task.factory.name}</Verbatim>
      </span>
    </>
  );
}

function taskLink(task: TaskRowView): string {
  return `#/task/${encodeURIComponent(task.id)}`;
}

const NO_WRAP = "whitespace-nowrap";

/**
 * The columns. Every one but the request has a fixed width (235 units); the table's least width
 * (`min-w-280`, the request 45 of it) leaves the request room for a useful part of its text.
 */
function columns(props: {
  readonly now: string;
  readonly runtimeAlive: boolean;
  readonly rework: string;
  readonly sort: Sort;
  readonly onSort: (sort: Sort) => void;
}): readonly Column<TaskRowView>[] {
  const { now } = props;
  const on = props.sort === "finished";
  return [
    {
      key: "status",
      header: "Status",
      className: "w-44",
      cellClassName: (task) =>
        task.status === "waiting_gate" && "rule-l border-l-accent",
      cell: (task) => (
        <StatusWithMeaning task={task} runtimeAlive={props.runtimeAlive} />
      ),
    },
    {
      key: "task",
      header: "Task",
      className: "w-24",
      // The ticket key under the id: which slice of the plan this task is (`ofs run --ticket`).
      cell: (task) => (
        <>
          <a href={taskLink(task)} className="font-mono">
            <Verbatim>{task.id}</Verbatim>
          </a>
          {task.ticket === undefined ? null : (
            // `break-all`: a key of 64 letters has nothing to wrap at, and the column is narrow.
            <span
              data-slot="task-ticket"
              className="block font-mono text-sm text-muted break-all"
            >
              <Verbatim>{task.ticket}</Verbatim>
            </span>
          )}
        </>
      ),
    },
    {
      key: "request",
      header: "Request",
      cell: (task) => <RequestCell task={task} link={taskLink(task)} />,
    },
    {
      key: "stage",
      header: "Stage",
      className: "w-30",
      cellClassName: () => "font-mono text-sm",
      cell: (task) =>
        task.stage === undefined ? "—" : <Verbatim>{task.stage}</Verbatim>,
    },
    {
      key: "age",
      header: "Age",
      hint: "Time since the task was created",
      numeric: true,
      className: "w-21",
      cellClassName: () => NO_WRAP,
      cellTitle: (task) => `created ${task.createdAt}`,
      cell: (task) => ageOrDash(task.createdAt, now),
    },
    {
      key: "in-status",
      header: "In status",
      hint: "Time in the current status",
      numeric: true,
      className: "w-21",
      cellClassName: () => NO_WRAP,
      cellTitle: (task) =>
        task.statusSince === undefined ? "" : `since ${task.statusSince}`,
      cell: (task) => ageOrDash(task.statusSince, now),
    },
    {
      key: "finished",
      header: "Finished",
      headerNode: <SortButton sort={props.sort} onSort={props.onSort} />,
      sort: on ? "descending" : undefined,
      hint: "When the task’s terminal event was written (empty while it has not finished). Sorts the list, newest first.",
      className: "w-44",
      cellClassName: () => cx("font-mono text-sm", NO_WRAP),
      cellAttributes: () => ({ "data-column": "finished" }),
      cellTitle: (task) =>
        task.finishedAt === undefined
          ? "this task has not finished"
          : `the task's terminal event, ${ageOrDash(task.finishedAt, now)} ago`,
      cell: (task) =>
        task.finishedAt === undefined ? "" : stamp(task.finishedAt),
    },
    {
      key: "cost",
      header: "Cost",
      hint: "Cost the agents reported",
      numeric: true,
      className: "w-32",
      cell: (task) => <CostCell cost={task.cost} />,
    },
    {
      key: "rework",
      header: "Rework",
      hint: props.rework,
      numeric: true,
      className: "w-19",
      cell: (task) => (
        <ReworkCell rework={task.rework} definition={props.rework} />
      ),
    },
  ];
}

export function TaskTable(props: {
  readonly rows: readonly TaskRowView[];
  readonly now: string;
  readonly runtimeAlive: boolean;
  /** The one definition of rework, stated under the list and in the Numbers view. */
  readonly rework: string;
  readonly sort: Sort;
  readonly onSort: (sort: Sort) => void;
  /** Changes when the filters do: paging starts again at the first page. */
  readonly resetKey: string;
}) {
  const { rows } = props;
  const [shown, sentinel] = useShownRows(rows.length, props.resetKey);
  return (
    <div className="mt-sm">
      <Table
        caption="Tasks"
        captionHidden
        className="min-w-280 table-fixed"
        columns={columns(props)}
        rows={rows.slice(0, shown)}
        rowKey={(task) => task.id}
        rowAttributes={(task) => ({ "data-status": task.status })}
        empty="No task matches these filters"
        footer={
          <>
            <div ref={sentinel} aria-hidden="true" data-slot="list-sentinel" />
            <p
              data-slot="list-foot"
              className="m-0 px-md py-xs text-sm text-muted"
            >
              {shown < rows.length
                ? `Showing ${shown} of ${rows.length}; more load as you scroll.`
                : plural(rows.length, "task")}
            </p>
            <p
              data-slot="list-legend"
              className="m-0 frame-t border-line px-md py-xs text-sm text-muted"
            >
              <strong className="text-ink-2">Rework: </strong>
              {props.rework}
            </p>
          </>
        }
      />
    </div>
  );
}
