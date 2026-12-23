/**
 * The Tasks page: every task of one factory as a list, under tabs by state, narrowed by stage, by
 * how it was started and by a text, and ordered. It reads and changes nothing. Where a person would
 * act it shows the command, or a control that is off until the control room can do it.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { FirstUse } from "../../kit/first-use.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import {
  FilterMenu,
  HowTo,
  ListBar,
  ListPage,
  PageActions,
  SearchField,
  Segments,
} from "../../kit/list-bar.tsx";
import { useTaskLines } from "../../contributions/places.tsx";
import { LongRows } from "../../kit/long-rows.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { type StateTab, StateTabs } from "../../kit/state-tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { pageAddress, readAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import {
  type Filters,
  filtersSearch,
  NO_FILTERS,
  narrowed,
  readFilters,
  SORTS,
  type Sort,
  TAB_IDS,
  type TabId,
} from "./filters.ts";
import {
  automationsOf,
  countsOf,
  type Listed,
  listOf,
  rowsFor,
  type StateTabId,
} from "./model.ts";
import { type TasksData, tasksQuery } from "./reads.ts";
import { useStill } from "./still.ts";

const TAB_LABELS = {
  all: "All tasks",
  waiting_gate: "Waiting on you",
  running: "Running",
  queued: "Queued",
  held: "Held",
  completed: "Complete",
  failed: "Failed",
  cancelled: "Cancelled",
} satisfies Record<TabId, string>;

/** The tabs that say how many they hold: what is under way or waits, and what failed. */
const COUNTED: ReadonlySet<TabId> = new Set([
  "waiting_gate",
  "running",
  "queued",
  "held",
  "failed",
]);

const notBuilt = (value: string, label: string): StateTab => ({
  value,
  label,
  notBuilt: true,
});

/** In the order of the design. Those the runtime has nothing for yet are off, at their place. */
function tabsOf(counts: Partial<Record<StateTabId, number>>): StateTab[] {
  const [all, ...states] = TAB_IDS.map((value) => ({
    value,
    label: TAB_LABELS[value],
    count: value !== "all" && COUNTED.has(value) ? counts[value] : undefined,
    waiting: value === "waiting_gate",
  }));
  const upTo = (id: TabId) => states.findIndex(({ value }) => value === id) + 1;
  return [
    ...(all === undefined ? [] : [all]),
    ...states.slice(0, upTo("failed")),
    notBuilt("blocked", "Blocked"),
    ...states.slice(upTo("failed")),
    notBuilt("archived", "Archived"),
    notBuilt("background", "Background tasks"),
    notBuilt("tests", "Tests"),
  ];
}

const SORT_LABELS = {
  newest: "Newest",
  oldest: "Oldest",
  finished: "Last finished",
  cost: "Highest cost",
} satisfies Record<Sort, string>;

const SORT_CHOICES = SORTS.map((value) => ({
  value,
  label: SORT_LABELS[value],
}));

const ALL = { value: "", label: "All" };

/** A stage or a trigger of a link that the list no longer has is still shown as what is chosen. */
const withChosen = (
  choices: readonly { value: string; label: string }[],
  chosen: string,
) =>
  choices.some(({ value }) => value === chosen)
    ? choices
    : [...choices, { value: chosen, label: chosen.replace(/^by:/, "") }];

const VIEWS = [
  { value: "list", label: "List", icon: "list" },
  { value: "board", label: "Board", icon: "dashboard", notBuilt: true },
] as const;

/** The filters of the address, and the way to set one: the address is where they are kept. */
function useFilters(factory: string) {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const { search } = new URL(address, "http://control-room.invalid");
  const filters = useMemo(() => readFilters(search), [search]);
  const set = (change: Partial<Filters>) => {
    const next = { ...filters, ...change };
    const to = pageAddress(factory, "tasks") + filtersSearch(next);
    // A text that is typed leaves one way back, not one for each letter.
    if (change.q === undefined) addresses.go(to);
    else addresses.replace(to);
  };
  return { filters, search, set };
}

function Bar(props: {
  readonly data: TasksData;
  readonly list: readonly Listed[];
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
  readonly note: string;
}) {
  const { data, list, filters, set, note } = props;
  const stages = data.stages.map((value) => ({ value, label: value }));
  const triggers = [
    { value: "manual", label: "Manual" },
    ...automationsOf(list).map((name) => ({
      value: `by:${name}`,
      label: name,
    })),
  ];
  return (
    <ListBar
      note={note}
      end={
        <>
          <FilterMenu
            label="Sort"
            choices={SORT_CHOICES}
            value={filters.sort}
            onChoose={(sort) =>
              set({ sort: SORTS.find((id) => id === sort) ?? "newest" })
            }
          />
          <Segments
            label="View"
            items={VIEWS}
            value="list"
            onChange={() => {}}
          />
        </>
      }
    >
      <SearchField
        label="Search tasks"
        value={filters.q}
        onChange={(q) => set({ q })}
      />
      <FilterMenu
        label="Stage"
        choices={withChosen([ALL, ...stages], filters.stage)}
        value={filters.stage}
        onChoose={(stage) => set({ stage })}
      />
      <FilterMenu
        label="Trigger"
        choices={withChosen([ALL, ...triggers], filters.trigger)}
        value={filters.trigger}
        onChoose={(trigger) => set({ trigger })}
      />
      <FilterMenu
        label="Worker"
        choices={[ALL]}
        value=""
        onChoose={() => {}}
        notBuilt
      />
    </ListBar>
  );
}

/** Why a tab has no row, when nothing else narrows the list. */
const NONE = {
  all: "This factory has no task.",
  waiting_gate: "No task waits on you.",
  running: "No task is running.",
  queued: "No task is queued.",
  held: "No task is held.",
  completed: "No task has completed.",
  failed: "No task has failed.",
  cancelled: "No task was cancelled.",
} satisfies Record<TabId, string>;

function NoRows(props: {
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
}) {
  const { filters, set } = props;
  if (!narrowed(filters))
    return (
      <Empty
        what={NONE[filters.tab]}
        next="A task that comes to this state appears here by itself."
      />
    );
  return (
    <Empty
      what="No task matches the search and the filters."
      next="Search for less, or show every task of this tab."
      action={
        <Button onClick={() => set({ ...NO_FILTERS, tab: filters.tab })}>
          Clear the search and the filters
        </Button>
      }
    />
  );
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

function Listing(props: {
  readonly factory: string;
  readonly data: TasksData;
}) {
  const { factory, data } = props;
  const { filters, search, set } = useFilters(factory);
  const list = useMemo(() => listOf(data, factory), [data, factory]);
  const counts = useMemo(() => countsOf(list), [list]);
  const found = useMemo(() => rowsFor(list, filters), [list, filters]);
  const still = useStill(found, search);
  const { waiting, held, hold } = still;
  // What plugins say of a task, in its row: one request for the list, none without a plugin.
  const lines = useTaskLines(factory);
  const rows = useMemo(
    () => still.rows.map((row) => ({ ...row, added: lines.get(row.id) })),
    [still.rows, lines],
  );
  // A count that gets a digit moves the tabs after it: while the reader is at the tabs or at the
  // list, the counts wait with the rows.
  const [shown, setShown] = useState(counts);
  if (!held && shown !== counts) setShown(counts);
  const tabs = (
    <div {...hold}>
      <StateTabs
        label="Tasks by state"
        tabs={tabsOf(held ? shown : counts)}
        value={filters.tab}
        onChange={(tab) =>
          set({ tab: TAB_IDS.find((id) => id === tab) ?? "all" })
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
        />
      }
    >
      <Stack gap="small">
        {filters.ids.length > 0 && <Chosen ids={filters.ids} set={set} />}
        {rows.length === 0 ? (
          <NoRows filters={filters} set={set} />
        ) : (
          <div {...hold}>
            <LongRows label="Tasks" rows={rows} now={data.now} />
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

function TaskList({ factory }: { readonly factory: string }) {
  const { ask } = useServices();
  const { data, isError, dataUpdatedAt } = useQuery(tasksQuery(ask, factory));
  if (data === undefined && isError)
    return (
      <Unavailable
        what="The server's answer about the tasks cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui --next" />}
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
      <Listing factory={factory} data={data} />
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
  return <TaskList factory={factory} />;
}
