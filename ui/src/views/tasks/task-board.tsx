/**
 * The task list as a board: a column per stage, in the order the server lists the stages, then
 * the tasks not started yet. A column shows its first 40 cards and links to the rest in the list.
 */
import type { TaskRowView } from "../../../../src/ui/server/api-types.ts";
import { ageOrDash, plural } from "../../format.ts";
import { CountBadge, StatusBadge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import { Verbatim } from "../../kit/text.tsx";
import { staleRunning } from "./parts.tsx";

export const BOARD_CARDS = 40;

interface Column {
  readonly stage: string;
  readonly tasks: readonly TaskRowView[];
}

/** The columns with at least one task: the known stages first, in their order. */
function boardColumns(
  rows: readonly TaskRowView[],
  stages: readonly string[],
): Column[] {
  const columns = new Map<string, TaskRowView[]>();
  for (const stage of stages) columns.set(stage, []);
  for (const task of rows) {
    const key = task.stage ?? "";
    const column = columns.get(key) ?? [];
    column.push(task);
    columns.set(key, column);
  }
  return [...columns]
    .filter(([, tasks]) => tasks.length > 0)
    .map(([stage, tasks]) => ({ stage, tasks }));
}

function stageName(stage: string): string {
  return stage === "" ? "not started" : stage;
}

function BoardCard(props: {
  readonly task: TaskRowView;
  readonly now: string;
  readonly runtimeAlive: boolean;
}) {
  const { task } = props;
  const age = `${ageOrDash(task.statusSince, props.now)} in status`;
  const facts = task.rework > 0 ? `${age} · sent back ${task.rework}×` : age;
  return (
    <li>
      <a
        href={`#/task/${encodeURIComponent(task.id)}`}
        data-slot="board-card"
        data-status={task.status}
        className={cx(
          "focus-ring flex flex-col gap-3xs rounded-card frame border-line bg-card px-sm py-xs text-ink no-underline hover:border-line-strong",
          task.status === "waiting_gate" && "rule-l border-l-accent",
        )}
      >
        <span className="flex flex-wrap items-start justify-between gap-xs">
          <StatusBadge
            status={task.status}
            stale={staleRunning(task, props.runtimeAlive)}
            retryDueAt={task.retryDueAt}
            wrap
          />
          {/* `break-all`: a key of 64 letters has nothing to wrap at, and a card is narrow. */}
          <span
            data-slot="board-task"
            className="font-mono text-sm text-muted break-all"
          >
            <Verbatim>{task.id}</Verbatim>
            {task.ticket === undefined ? null : (
              <span data-slot="task-ticket">
                {" "}
                <Verbatim>{task.ticket}</Verbatim>
              </span>
            )}
          </span>
        </span>
        <span data-slot="board-title" className="break-words">
          {task.title === "" ? "(empty request)" : task.title}
        </span>
        <span className="text-sm text-muted">
          <Verbatim>{task.factory.name}</Verbatim>
          {` · ${facts}`}
        </span>
      </a>
    </li>
  );
}

function BoardColumn(props: {
  readonly column: Column;
  readonly now: string;
  readonly runtimeAlive: boolean;
}) {
  const { stage, tasks } = props.column;
  const name = stageName(stage);
  const more = tasks.length - BOARD_CARDS;
  return (
    <section
      role="listitem"
      aria-label={`${name}: ${plural(tasks.length, "task")}`}
      data-slot="board-column"
      className="w-65 flex-none rounded-panel frame border-line bg-surface-alt p-xs"
    >
      <h3
        data-slot="board-head"
        className="m-0 mb-xs flex items-center justify-between gap-xs font-mono text-sm"
      >
        {stage === "" ? name : <Verbatim>{name}</Verbatim>}
        <CountBadge count={tasks.length} what="tasks" />
      </h3>
      <ul className="m-0 grid list-none gap-xs p-0">
        {tasks.slice(0, BOARD_CARDS).map((task) => (
          <BoardCard
            key={task.id}
            task={task}
            now={props.now}
            runtimeAlive={props.runtimeAlive}
          />
        ))}
      </ul>
      {more > 0 ? (
        <a
          data-slot="board-more"
          href={`#/tasks?${new URLSearchParams({ stage }).toString()}`}
          className="mt-xs block text-sm"
        >
          {more} more in the list
        </a>
      ) : null}
    </section>
  );
}

export function TaskBoard(props: {
  readonly rows: readonly TaskRowView[];
  readonly stages: readonly string[];
  readonly now: string;
  readonly runtimeAlive: boolean;
}) {
  return (
    <div
      role="list"
      aria-label="Tasks by stage"
      data-slot="board"
      className="mt-sm flex items-start gap-sm overflow-x-auto pb-xs"
    >
      {boardColumns(props.rows, props.stages).map((column) => (
        <BoardColumn
          key={column.stage}
          column={column}
          now={props.now}
          runtimeAlive={props.runtimeAlive}
        />
      ))}
    </div>
  );
}
