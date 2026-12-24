/**
 * What every tab of Metrics has over its cards: the row of tabs, and the filters the numbers are
 * narrowed by with the range at the end of their row.
 */
import type { ReactNode } from "react";
import { Button, IconButton } from "../../kit/button.tsx";
import { Icon } from "../../kit/icon.tsx";
import { FilterPill, FilterRow } from "../../kit/metric-filter.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { RANGES, useChoices } from "./choices.ts";
import { FIRST_TAB, isBuilt, type Tab, TABS } from "./measures.ts";

const noChoice = () => undefined;

/** What the numbers are narrowed by, and at the end of the row the range they are of. */
export function Filters(props: {
  readonly workers: readonly string[] | undefined;
  /** Before the range: what else is chosen of the period. */
  readonly beside?: ReactNode;
}) {
  const { range, worker, set } = useChoices();
  const all = [{ value: "", label: "All" }];
  const workers = [
    ...all,
    ...(props.workers ?? []).map((name) => ({ value: name, label: name })),
  ];
  return (
    <FilterRow
      end={
        <>
          {props.beside}
          <FilterPill
            label="Range"
            icon="clock"
            choices={RANGES.map(({ value, label }) => ({ value, label }))}
            value={range}
            onChoose={(next) => {
              const chosen = RANGES.find(({ value }) => value === next);
              if (chosen !== undefined) set({ range: chosen.value });
            }}
          />
        </>
      }
    >
      <FilterPill
        label="Repo"
        choices={all}
        value=""
        onChoose={noChoice}
        notBuilt
      />
      <FilterPill
        label="Automation"
        choices={all}
        value=""
        onChoose={noChoice}
        notBuilt
      />
      <FilterPill
        label="Worker"
        choices={workers}
        value={worker}
        onChoose={(next) => set({ worker: next })}
        notBuilt={props.workers === undefined}
      />
    </FilterRow>
  );
}

/** After the tabs: what the numbers are, and the design's control that arranges the cards. */
const HeadEnd = () => (
  <>
    <Tooltip
      stays
      text="How the tasks of this factory ended and what they needed. Counts come from each task's log on this machine."
    >
      <IconButton
        framed
        label="About these metrics"
        icon={<Icon name="info" />}
      />
    </Tooltip>
    <Tooltip text="Not built yet">
      <Button size="setting" aria-disabled>
        <Icon name="dashboard" />
        Arrange
      </Button>
    </Tooltip>
  </>
);

/**
 * The page's title with the tabs beside it, over the body of the one that is open. A tab of the
 * design that is not built is there, off, and says so.
 */
export function TabRow(props: {
  readonly open: Tab;
  readonly children: ReactNode;
}) {
  const { set } = useChoices();
  return (
    <Tabs
      label="Kinds of measures"
      look="head"
      head={{ title: "Metrics", end: <HeadEnd /> }}
      value={props.open.id}
      onChange={(next) => set({ tab: next === FIRST_TAB ? "" : next })}
      items={TABS.map((one) => ({
        value: one.id,
        label: one.label,
        ...(one.plugin === true && { icon: "plugin" as const }),
        ...(isBuilt(one)
          ? { content: one.id === props.open.id ? props.children : null }
          : { content: null, disabled: true, hint: "Not built yet" }),
      }))}
    />
  );
}
