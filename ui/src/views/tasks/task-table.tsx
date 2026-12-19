/**
 * The task list as a table. The kit's Table cannot carry a header that is a button (the
 * Finished column sorts the list) or rows that load in pages as they scroll into view, so this
 * one is built here with the table's own tokens and slots.
 */
import { useEffect, useState } from "react";
import type { TaskRowView } from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { cx } from "../../kit/cx.ts";
import { Icon } from "../../kit/icons.tsx";
import type { Sort } from "./filters.ts";
import { CostCell, ReworkCell, StatusWithMeaning } from "./parts.tsx";
import { ageOrDash, stamp } from "./time.ts";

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

const HEAD = "frame-b border-line p-cell text-sm font-semibold text-ink-2";
const CELL = "p-cell align-top";

function SortHeader(props: {
  readonly sort: Sort;
  readonly onSort: (sort: Sort) => void;
}) {
  const on = props.sort === "finished";
  return (
    <th
      scope="col"
      data-slot="table-header"
      aria-sort={on ? "descending" : undefined}
      title="When the task’s terminal event was written (empty while it has not finished). Sorts the list, newest first."
      className={cx(HEAD, "w-44")}
    >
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
    </th>
  );
}

function Row(props: {
  readonly task: TaskRowView;
  readonly now: string;
  readonly runtimeAlive: boolean;
  readonly rework: string;
}) {
  const { task, now } = props;
  const link = `#/task/${encodeURIComponent(task.id)}`;
  const finished = task.finishedAt;
  return (
    <tr
      data-slot="table-row"
      data-status={task.status}
      className="frame-t border-line first:border-t-0 hover:bg-surface-alt focus-within:bg-surface-alt"
    >
      <td
        data-slot="table-cell"
        className={cx(
          CELL,
          // A long status ("running · no runtime process") wraps in its column, never over the next.
          "[&_[data-slot=status-badge]]:whitespace-normal",
          task.status === "waiting_gate" && "rule-l border-l-accent",
        )}
      >
        <StatusWithMeaning task={task} runtimeAlive={props.runtimeAlive} />
      </td>
      <td data-slot="table-cell" className={CELL}>
        <a href={link} className="font-mono">
          {task.id}
        </a>
      </td>
      <td data-slot="table-cell" className={cx(CELL, "min-w-0")}>
        <a
          href={link}
          tabIndex={-1}
          title={task.title}
          className="block truncate no-underline hover:underline"
        >
          {task.title === "" ? "(empty request)" : task.title}
        </a>
        <span className="block text-sm text-muted">{task.factory.name}</span>
      </td>
      <td data-slot="table-cell" className={cx(CELL, "font-mono text-sm")}>
        {task.stage ?? "—"}
      </td>
      <td
        data-slot="table-cell"
        title={`created ${task.createdAt}`}
        className={cx(CELL, "text-right tabular-nums whitespace-nowrap")}
      >
        {ageOrDash(task.createdAt, now)}
      </td>
      <td
        data-slot="table-cell"
        title={
          task.statusSince === undefined ? "" : `since ${task.statusSince}`
        }
        className={cx(CELL, "text-right tabular-nums whitespace-nowrap")}
      >
        {ageOrDash(task.statusSince, now)}
      </td>
      <td
        data-slot="table-cell"
        data-column="finished"
        title={
          finished === undefined
            ? "this task has not finished"
            : `the task's terminal event, ${ageOrDash(finished, now)} ago`
        }
        className={cx(CELL, "font-mono text-sm whitespace-nowrap")}
      >
        {finished === undefined ? "" : stamp(finished)}
      </td>
      <td
        data-slot="table-cell"
        className={cx(CELL, "text-right tabular-nums")}
      >
        <CostCell cost={task.cost} />
      </td>
      <td
        data-slot="table-cell"
        className={cx(CELL, "text-right tabular-nums")}
      >
        <ReworkCell rework={task.rework} definition={props.rework} />
      </td>
    </tr>
  );
}

function Header(props: {
  readonly rework: string;
  readonly sort: Sort;
  readonly onSort: (sort: Sort) => void;
}) {
  const numeric = cx(HEAD, "text-right");
  return (
    <thead data-slot="table-head" className="bg-table-head text-left">
      <tr>
        <th scope="col" data-slot="table-header" className={cx(HEAD, "w-52")}>
          Status
        </th>
        <th scope="col" data-slot="table-header" className={cx(HEAD, "w-24")}>
          Task
        </th>
        <th scope="col" data-slot="table-header" className={HEAD}>
          Request
        </th>
        <th scope="col" data-slot="table-header" className={cx(HEAD, "w-30")}>
          Stage
        </th>
        <th
          scope="col"
          data-slot="table-header"
          title="Time since the task was created"
          className={cx(numeric, "w-21")}
        >
          Age
        </th>
        <th
          scope="col"
          data-slot="table-header"
          title="Time in the current status"
          className={cx(numeric, "w-21")}
        >
          In status
        </th>
        <SortHeader sort={props.sort} onSort={props.onSort} />
        <th
          scope="col"
          data-slot="table-header"
          title="Cost the agents reported"
          className={cx(numeric, "w-32")}
        >
          Cost
        </th>
        <th
          scope="col"
          data-slot="table-header"
          title={props.rework}
          className={cx(numeric, "w-19")}
        >
          Rework
        </th>
      </tr>
    </thead>
  );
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
    <div
      data-slot="table-frame"
      className="mt-sm overflow-x-auto rounded-table frame border-line bg-surface"
    >
      <table
        data-slot="table"
        className="w-full min-w-265 table-fixed border-collapse"
      >
        <caption className="sr-only">Tasks</caption>
        <Header rework={props.rework} sort={props.sort} onSort={props.onSort} />
        <tbody>
          {rows.slice(0, shown).map((task) => (
            <Row
              key={task.id}
              task={task}
              now={props.now}
              runtimeAlive={props.runtimeAlive}
              rework={props.rework}
            />
          ))}
        </tbody>
      </table>
      <div ref={sentinel} aria-hidden="true" data-slot="list-sentinel" />
      <p data-slot="list-foot" className="m-0 px-md py-xs text-sm text-muted">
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
    </div>
  );
}
