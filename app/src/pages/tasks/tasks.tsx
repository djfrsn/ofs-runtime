/**
 * The Tasks page: every task of one factory as a list or a board, under tabs by state, narrowed by stage, by
 * how it was started and by a text, and ordered. It reads and changes nothing. Where a person would
 * act it shows the command, or a control that is off until the control room can do it.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { FirstUse } from "../../kit/first-use.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { HowTo, ListPage, PageActions } from "../../kit/list-bar.tsx";
import { useTaskLines } from "../../contributions/places.tsx";
import { LongRows } from "../../kit/long-rows.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { Chip } from "../../kit/pill.tsx";
import { type StateTab, StateTabs } from "../../kit/state-tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { YOURS } from "../../data/doing.ts";
import { PlanTabs } from "../../plans/plan-tabs.tsx";
import { pageAddress, readAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { Bar } from "./bar.tsx";
import { cardsOf } from "./card.tsx";
import {
  cardsFor,
  inPlace,
  type Placed,
  saysNone,
  showsFinished,
  listsFinished,
} from "./columns.ts";
import { useDue } from "./due.ts";
import {
  type Filters,
  filtersSearch,
  NO_FILTERS,
  readFilters,
  TAB_IDS,
  type TabId,
} from "./filters.ts";
import {
  countsOf,
  factoryNames,
  finishersOf,
  listOf,
  rowsFor,
  type StateTabId,
} from "./model.ts";
import { type TasksData, tasksQuery } from "./reads.ts";
import { Finishers, HAND_NOTE } from "./finishers.tsx";
import { NoRows } from "./no-rows.tsx";
import { StageBoard, useBlueprint } from "./stages.tsx";
import { useStill } from "./still.ts";
import { type Shown, useView } from "./use-view.ts";
import { viewIn, withView } from "./view.ts";

const TAB_LABELS = {
  all: "All tasks",
  waiting_gate: YOURS.waiting,
  running: "Running",
  waiting: "Waiting",
  queued: "Queued",
  held: "Held",
  completed: "Completed",
  failed: "Failed",
  blocked: YOURS.blocked,
  cancelled: "Cancelled",
} satisfies Record<TabId, string>;

/** The tabs that say how many they hold: what is under way or waits, and what failed. */
const COUNTED: ReadonlySet<TabId> = new Set([
  "waiting_gate",
  "running",
  "waiting",
  "queued",
  "held",
  "failed",
  "blocked",
]);

const notBuilt = (value: string, label: string): StateTab => ({
  value,
  label,
  notBuilt: true,
});

/** In the order of the design. Those the runtime has nothing for yet are off, at their place. */
function tabsOf(counts: Partial<Record<StateTabId, number>>): StateTab[] {
  return [
    ...TAB_IDS.map((value) => ({
      value,
      label: TAB_LABELS[value],
      count: value !== "all" && COUNTED.has(value) ? counts[value] : undefined,
      waiting: value === "waiting_gate",
    })),
    notBuilt("archived", "Archived"),
    notBuilt("background", "Background tasks"),
    notBuilt("tests", "Tests"),
  ];
}

/** Whose tasks are listed: those of the factory of the address, or of every factory. */
interface Scope {
  readonly factory: string;
  readonly every: boolean;
}

/** The filters of the address, and the way to set one: the address is where they are kept. */
function useFilters({ factory, every }: Scope) {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const { search } = new URL(address, "http://control-room.invalid");
  // On the list of one factory a link's `factory=` says nothing: the address has named it.
  const filters = useMemo(() => {
    const read = readFilters(search);
    return every ? read : { ...read, factory: "" };
  }, [search, every]);
  const set = (change: Partial<Filters>) => {
    const next = { ...filters, ...change };
    // A view the address asked for is not a filter, and stays.
    const to =
      pageAddress(factory, every ? "all-tasks" : "tasks") +
      withView(filtersSearch(next), viewIn(search));
    // A text that is typed leaves one way back, not one for each letter.
    if (change.q === undefined) addresses.go(to);
    else addresses.replace(to);
  };
  return { filters, search, set };
}

/** The tasks a link from elsewhere chose, and the way back to all of them. */
function Chosen(props: {
  readonly ids: readonly string[];
  readonly set: (change: Partial<Filters>) => void;
}) {
  const { ids, set } = props;
  const words =
    ids.length === 1
      ? "Only the task a link chose is listed."
      : `Only the ${ids.length.toLocaleString("en-US")} tasks a link chose are listed.`;
  return (
    <p className="ofs-list-chosen">
      {words}{" "}
      <Button look="link" onClick={() => set({ ids: [] })}>
        Show all tasks
      </Button>
    </p>
  );
}

const changesNote = (waiting: number) => {
  if (waiting === 0) return "";
  return waiting === 1
    ? "1 change is shown when you move away"
    : `${waiting.toLocaleString("en-US")} changes are shown when you move away`;
};

const START = "Start it in your terminal. It appears here by itself.";

/** The command that starts a task of this factory, by the name the factory is registered under. */
const startCommand = (data: TasksData | undefined, factory: string) => {
  const name = data?.factories.find(({ id }) => id === factory)?.name;
  return `ofs run "what to do" --factory ${name ?? factory}`;
};

function NewTask(props: { readonly label: string; readonly command: string }) {
  return (
    <Popover
      title="New task"
      trigger={
        <Button look="primary">
          <Icon name="add" />
          {props.label}
        </Button>
      }
    >
      <HowTo>
        <Text text={START} />
        <Command command={props.command} />
      </HowTo>
    </Popover>
  );
}

function Listing(
  props: Scope & { readonly data: TasksData; readonly shown: Shown },
) {
  const { factory, every, shown } = props;
  const data = useDue(props.data);
  const { filters, search, set } = useFilters({ factory, every });
  const list = useMemo(() => listOf(data, every), [data, every]);
  const says = useMemo(() => cardsOf(data), [data]);
  const counts = useMemo(
    () => ({ tabs: countsOf(list), finishers: finishersOf(list) }),
    [list],
  );
  const board = shown.view === "board";
  const finished = showsFinished(filters, shown.finished);
  const found = useMemo(
    (): Placed[] =>
      board ? cardsFor(list, filters, finished) : rowsFor(list, filters),
    [list, filters, board, finished],
  );
  const asked = `${search} ${shown.view} ${finished}`;
  const still = useStill(found, asked, inPlace);
  const { waiting, held, hold } = still;
  // What plugins say of a task, in its row: one request for the list, none without a plugin. It
  // is asked of one factory, so the list of every factory has the task's factory there.
  const lines = useTaskLines(every || board ? "" : factory);
  const rows = useMemo(() => {
    const names = factoryNames(data);
    const owners = new Map(
      data.tasks.map((task) => [task.id, names.get(task.factory.id)]),
    );
    const factoryOf = (id: string) => (
      <Chip
        text={owners.get(id) ?? ""}
        detail={`Of the factory ${owners.get(id)}`}
      />
    );
    return still.rows.map((row) => ({
      ...row,
      added: every ? factoryOf(row.id) : lines.get(row.id),
    }));
  }, [still.rows, lines, data, every]);
  // A count that gets a digit moves the tabs after it: while the reader is at the tabs or at the
  // list, the counts wait with the rows.
  const [told, setTold] = useState(counts);
  if (!held && told !== counts) setTold(counts);
  const said = held ? told : counts;
  const tabs = (
    <div {...hold}>
      <StateTabs
        label="Tasks by state"
        tabs={tabsOf(said.tabs)}
        value={filters.tab}
        onChange={(tab) =>
          set({ tab: TAB_IDS.find((id) => id === tab) ?? "all", by: "all" })
        }
      />
    </div>
  );
  if (list.length === 0)
    return (
      <ListPage tabs={tabs}>
        <FirstUse
          title="No tasks on this machine yet"
          text="Tasks you start from your terminal, and tasks an automation starts, show up in this list."
          actions={
            <>
              <Tooltip text="Not built yet">
                <Button look="ghost" aria-disabled>
                  <Icon name="blueprint" />
                  Take the blueprint tour
                </Button>
              </Tooltip>
              <NewTask
                label="Start a task"
                command={startCommand(data, factory)}
              />
            </>
          }
          foot={
            data.runtimeAlive
              ? { state: "ok", text: "Runner online · ready to pick up work" }
              : {
                  state: "warn",
                  text: "Runner not running · a task waits until it is started",
                }
          }
        />
      </ListPage>
    );
  const none = board ? saysNone(still.rows, filters) : rows.length === 0;
  return (
    <ListPage
      tabs={tabs}
      bar={
        <Bar
          data={data}
          list={list}
          filters={filters}
          set={set}
          note={changesNote(waiting)}
          every={every}
          shown={shown}
        />
      }
      {...(filters.tab === "completed" && {
        parts: {
          choice: (
            <Finishers
              counts={said.finishers}
              value={filters.by}
              onChoose={(by) => set({ by })}
            />
          ),
          note: HAND_NOTE,
        },
      })}
    >
      <Stack gap="small">
        {filters.ids.length > 0 && <Chosen ids={filters.ids} set={set} />}
        {none ? (
          <NoRows filters={filters} set={set} unfinished={board && !finished} />
        ) : (
          <div {...hold}>
            {board ? (
              <StageBoard
                factory={factory}
                data={data}
                cards={still.rows}
                says={says}
                finished={finished}
                listsFinished={listsFinished(filters)}
                list={{
                  kind: "inside",
                  path:
                    pageAddress(factory, "tasks") +
                    withView(filtersSearch(filters), "list"),
                }}
              />
            ) : (
              <LongRows label="Tasks" rows={rows} now={data.now} says={says} />
            )}
          </div>
        )}
      </Stack>
    </ListPage>
  );
}

/** Laid out and not shown while the real one loads, so that the tabs and the bar hold their place. */
const PLACEHOLDER: TasksData = {
  now: "",
  tasks: [],
  factories: [],
  stages: [],
  runtimeAlive: true,
  definitions: { rework: "" },
};

export function TaskList({ factory, every }: Scope) {
  const { ask } = useServices();
  const { data, isError, dataUpdatedAt } = useQuery(
    tasksQuery(ask, every ? undefined : factory),
  );
  const shown = useView(factory, every);
  // Asked for beside the tasks, and not after them.
  useBlueprint(factory, shown.view === "board");
  if (data === undefined && isError)
    return (
      <Unavailable
        what="The server's answer about the tasks cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui" />}
      />
    );
  if (data === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the tasks" }}>
        <ListPage
          tabs={
            <StateTabs
              label="Tasks by state"
              tabs={tabsOf({})}
              value="all"
              onChange={() => {}}
            />
          }
          bar={
            <Bar
              data={PLACEHOLDER}
              list={[]}
              filters={NO_FILTERS}
              set={() => {}}
              note=""
              every={every}
              shown={shown}
            />
          }
        >
          {null}
        </ListPage>
      </Content>
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Listing factory={factory} every={every} data={data} shown={shown} />
    </Content>
  );
}

/** The line under the page's title. */
export const about = "Tasks executed on this machine by the local runner.";

/** What stands beside the page's title: nothing over one task, and nothing while there is none. */
export function Action() {
  const { ask, addresses } = useServices();
  const place = readAddress(addresses.current());
  const listed = place.kind === "page" && place.task === undefined;
  const factory = place.kind === "page" ? place.factory : "";
  const { data } = useQuery({
    ...tasksQuery(ask, factory),
    enabled: listed,
  });
  if (!listed || data?.tasks.length === 0) return null;
  return (
    <PageActions>
      <ButtonLink
        icon={<Icon name="clock" />}
        text="Gate history"
        to={{
          kind: "inside",
          path: `${pageAddress(factory, "inbox")}?tab=answered`,
        }}
      />
      <NewTask label="New task" command={startCommand(data, factory)} />
    </PageActions>
  );
}

/** The list. One task has a page of its own (`pages/task/`), which the registry gives its address. */
export function Page({ factory }: PageProps) {
  return (
    <PlanTabs factory={factory}>
      <TaskList factory={factory} every={false} />
    </PlanTabs>
  );
}
