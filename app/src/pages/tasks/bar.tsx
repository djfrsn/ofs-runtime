/** The bar over the list of tasks: the search, what the list is narrowed by, and its order. */
import {
  FilterMenu,
  FilterSwitch,
  ListBar,
  SearchField,
  Segments,
} from "../../kit/list-bar.tsx";
import { type Filters, SORTS, type Sort } from "./filters.ts";
import { automationsOf, factoryNames, type Listed } from "./model.ts";
import type { TasksData } from "./reads.ts";
import type { Shown } from "./use-view.ts";
import { VIEWS } from "./view.ts";

const SORT_LABELS = {
  newest: "Newest",
  oldest: "Oldest",
  finished: "Last finished",
  cost: "Highest cost",
  slowest: "Slowest",
  stage: "Stage",
} satisfies Record<Sort, string>;

const SORT_CHOICES = SORTS.map((value) => ({
  value,
  label: SORT_LABELS[value],
}));

const ALL = { value: "", label: "All" };

/** A stage, a trigger or a factory of a link that the list no longer has is still shown as what is chosen. */
const withChosen = (
  choices: readonly { value: string; label: string }[],
  chosen: string,
) =>
  choices.some(({ value }) => value === chosen)
    ? choices
    : [...choices, { value: chosen, label: chosen.replace(/^by:/, "") }];

/** A board has the stages of one blueprint: the list of every factory has none yet. */
const viewsOf = (every: boolean) =>
  [
    { value: "list", label: "List", icon: "list" },
    { value: "board", label: "Board", icon: "dashboard", notBuilt: every },
  ] as const;

export function Bar(props: {
  readonly data: TasksData;
  readonly list: readonly Listed[];
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
  readonly note: string;
  /** The list is of every factory: it is narrowed by factory too. */
  readonly every: boolean;
  readonly shown: Shown;
}) {
  const { data, list, filters, set, note, every, shown } = props;
  const stages = data.stages.map((value) => ({ value, label: value }));
  const triggers = [
    { value: "manual", label: "Person" },
    { value: "agent", label: "Agent" },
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
            items={viewsOf(every)}
            value={shown.view}
            onChange={(view) =>
              shown.setView(VIEWS.find((id) => id === view) ?? "list")
            }
          />
        </>
      }
    >
      <SearchField
        label="Search tasks"
        value={filters.q}
        onChange={(q) => set({ q })}
      />
      {every && (
        <FilterMenu
          label="Factory"
          choices={withChosen(
            [
              ALL,
              ...[...factoryNames(data)].map(([value, label]) => ({
                value,
                label,
              })),
            ],
            filters.factory,
          )}
          value={filters.factory}
          onChoose={(factory) => set({ factory })}
        />
      )}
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
      {shown.view === "board" && (
        <FilterSwitch
          label="Show finished tasks"
          checked={shown.finished}
          onChange={shown.setFinished}
        />
      )}
    </ListBar>
  );
}
