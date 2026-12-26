/**
 * How many tasks of a factory run and how many wait for a person, as a mark and a number each; and
 * the list of those that run, behind their number on the Tasks row.
 */
import { useQuery } from "@tanstack/react-query";
import { type RefObject, useRef, useState } from "react";
import { titledOf } from "../data/title.ts";
import type { DataState } from "../kit/data-state.tsx";
import {
  ListPopover,
  PopoverRows,
  type PopoverRow,
} from "../kit/list-popover.tsx";
import { stageName } from "../kit/stage-words.ts";
import { filtersSearch, NO_FILTERS } from "../pages/tasks/filters.ts";
import { tasksQuery, type TasksData } from "../pages/tasks/reads.ts";
import { pageAddress, taskAddress } from "./address.ts";
import { ageOf } from "./age.ts";
import { useClockTime } from "./clock.ts";
import { type FactoryGroup, WORK_WORDS } from "./groups.ts";
import { written } from "./navigation.ts";
import { useServices } from "./services.ts";
import { TaskMark } from "./task-mark.tsx";

/** The mark and its number, with the words for who does not see the mark. */
const Marked = (props: {
  readonly kind: keyof typeof WORK_WORDS;
  readonly count: number;
}) => (
  <>
    <TaskMark kind={props.kind} />
    {written(props.count)}
    <span className="kit-spoken"> {WORK_WORDS[props.kind]}</span>
  </>
);

const Count = (props: Parameters<typeof Marked>[0]) => (
  <span className="shell-work" data-kind={props.kind}>
    <Marked {...props} />
  </span>
);

/** Both counts at the end of a factory's name. A zero is not drawn. */
export function WorkCounts({
  running,
  waiting,
}: Pick<FactoryGroup, "running" | "waiting">) {
  if (running.length === 0 && waiting === 0) return null;
  return (
    <span className="shell-works">
      {running.length > 0 && <Count kind="running" count={running.length} />}
      {running.length > 0 && waiting > 0 && (
        <span className="kit-spoken">, </span>
      )}
      {waiting > 0 && <Count kind="waiting" count={waiting} />}
    </span>
  );
}

/**
 * The tasks with these ids, newest first as the Tasks page has them. One that starts while the list
 * is open comes after the others, so that none of them moves under the pointer.
 */
function useInPlace(data: TasksData | undefined, ids: readonly string[]) {
  const wanted = new Set(ids);
  const found = new Map(
    data?.tasks.flatMap((task) =>
      wanted.has(task.id) ? [[task.id, task] as const] : [],
    ),
  );
  const [order, setOrder] = useState<readonly string[]>([]);
  const next = [...new Set([...order, ...found.keys()])].filter((id) =>
    found.has(id),
  );
  if (next.join("\n") !== order.join("\n")) setOrder(next);
  return next.flatMap((id) => found.get(id) ?? []);
}

/** Where the list is, for the line in the place of its rows. */
function stateOf(known: boolean, failed: boolean): DataState {
  if (known) return { kind: "ready" };
  return failed
    ? { kind: "error", message: "The server did not answer" }
    : { kind: "loading" };
}

function RunningList(props: {
  readonly factory: string;
  readonly running: readonly string[];
  readonly task: string | undefined;
  readonly onChoose: () => void;
}) {
  const { factory, running, task: viewed, onChoose } = props;
  const { ask } = useServices();
  const { data, isError } = useQuery(tasksQuery(ask, factory));
  const now = useClockTime(data?.now ?? "");
  const rows = useInPlace(data, running).map(
    (task): PopoverRow => ({
      id: task.id,
      of: { ...titledOf(task), ticket: undefined },
      mark: <TaskMark kind="running" />,
      detail: task.stage === undefined ? undefined : stageName(task.stage),
      end: ageOf(task.statusSince ?? task.createdAt, now),
      href: taskAddress(factory, task.id),
      current: task.id === viewed,
    }),
  );
  return (
    <PopoverRows
      rows={rows}
      // A task that has just started is counted a moment before its row is read.
      state={stateOf(
        data !== undefined && (rows.length > 0 || running.length === 0),
        isError,
      )}
      empty="No running tasks"
      all={{
        text: "All running",
        href:
          pageAddress(factory, "tasks") +
          filtersSearch({ ...NO_FILTERS, tab: "running" }),
      }}
      onChoose={onChoose}
    />
  );
}

/** What stands at the end of the Tasks row: the count that opens the list, and what waits. */
export function TasksRowEnd(props: {
  readonly group: FactoryGroup;
  /** The task on the screen. */
  readonly task: string | undefined;
  /** The row's own link: it takes the focus back when nothing runs any more. */
  readonly link: RefObject<HTMLAnchorElement | null>;
}) {
  const { group, task, link } = props;
  const { id, running, waiting } = group;
  const [open, setOpen] = useState(false);
  // The list hangs from a place of the row and not from its button, which is wider with every
  // digit and is gone when the last task ends.
  const from = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span ref={from} className="shell-work-from" />
      <ListPopover
        label="Running tasks"
        open={open}
        onOpen={setOpen}
        from={from}
        back={() => (running.length > 0 ? true : link.current)}
        trigger={
          <button
            type="button"
            className="shell-work"
            data-kind="running"
            hidden={running.length === 0}
          >
            {running.length > 0 && (
              <Marked kind="running" count={running.length} />
            )}
          </button>
        }
      >
        <RunningList
          factory={id}
          running={running}
          task={task}
          onChoose={() => setOpen(false)}
        />
      </ListPopover>
      {waiting > 0 && (
        // The link says it already, after what runs.
        <span className="shell-works" aria-hidden="true">
          <Count kind="waiting" count={waiting} />
        </span>
      )}
    </>
  );
}
