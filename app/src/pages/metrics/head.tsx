/**
 * What every tab of Metrics has over its cards: the row of tabs, and the filters the numbers are
 * narrowed by with the range at the end of their row.
 */
import type { ReactNode } from "react";
import { IconButton } from "../../kit/button.tsx";
import { Icon } from "../../kit/icon.tsx";
import { FilterPill, FilterRow } from "../../kit/metric-filter.tsx";
import { workerName } from "../../kit/stage-words.ts";
import { Tabs } from "../../kit/tabs.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { useContributed } from "../../contributions/places.tsx";
import { useShows } from "../../shell/experimental.ts";
import { CLOSED, RANGES, useChoices } from "./choices.ts";
import { FIRST_TAB, isBuilt, type Tab, tabsWith } from "./measures.ts";

const noChoice = () => undefined;

const ALL = [{ value: "", label: "All" }];

/** One of the filters whose choices the server names; it is off with a server that names none. */
function Narrowing(props: {
  readonly label: string;
  readonly by: "automation" | "worker";
  readonly names: readonly string[] | undefined;
}) {
  const { label, by, names } = props;
  const { [by]: chosen, set } = useChoices();
  return (
    <FilterPill
      label={label}
      choices={[
        ...ALL,
        ...(names ?? []).map((name) => ({
          value: name,
          label: by === "worker" ? workerName(name) : name,
        })),
      ]}
      value={chosen}
      onChoose={(next) => set({ [by]: next })}
      notBuilt={names === undefined}
    />
  );
}

/** What the numbers are narrowed by, and at the end of the row the range they are of. */
export function Filters(props: {
  readonly automations: readonly string[] | undefined;
  readonly workers: readonly string[] | undefined;
  /** Before the range: what else is chosen of the period. */
  readonly beside?: ReactNode;
}) {
  const { range, set } = useChoices();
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
        choices={ALL}
        value=""
        onChoose={noChoice}
        notBuilt
      />
      <Narrowing label="Automation" by="automation" names={props.automations} />
      <Narrowing label="Worker" by="worker" names={props.workers} />
    </FilterRow>
  );
}

/** After the tabs: what the numbers are. */
const HeadEnd = () => (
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
);

/**
 * The tabs of the page. What plugins add to the factory is the list the frame has asked for already;
 * `awaited` until its first answer, also one that failed: the tabs are then the runtime's own.
 */
export function useTabs(factory: string) {
  const { data, isFetched } = useContributed(factory);
  const shows = useShows();
  return { tabs: tabsWith(data?.plugins ?? [], shows), awaited: !isFetched };
}

/**
 * The page's title with the tabs beside it, over the body of the one that is open. A tab of the
 * design that is not built is there, off, and says so.
 */
export function TabRow(props: {
  readonly factory: string;
  readonly open: Tab;
  readonly children: ReactNode;
}) {
  const { set } = useChoices();
  const { tabs } = useTabs(props.factory);
  return (
    <Tabs
      label="Kinds of measures"
      look="head"
      head={{ title: "Metrics", end: <HeadEnd /> }}
      value={props.open.id}
      onChange={(next) =>
        set({ tab: next === FIRST_TAB ? "" : next, ...CLOSED })
      }
      items={tabs.map((one) => ({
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
