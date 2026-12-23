/**
 * Metrics: how the tasks of one factory ended over a range and what they needed, laid out as the
 * design's board has its Reliability tab. Its tabs, cards and measures come from a registry
 * (`measures.ts`). It reads and changes nothing; a number leads to the tasks behind it.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, ButtonLink, IconButton } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { MetricNote } from "../../kit/metric.tsx";
import { FilterPill, FilterRow } from "../../kit/metric-filter.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { RANGES, useChoices, withChoice } from "./choices.ts";
import { type Tab, TABS } from "./measures.ts";
import { Cards, Headlines, type Shown } from "./parts.tsx";
import { PLACEHOLDER } from "./placeholder.ts";
import { metricsQuery, type NumbersData } from "./reads.ts";

/** Beside the page's title: what the numbers are, and the design's control that arranges the cards. */
export function Action() {
  return (
    <Row gap="small">
      <Tooltip text="How the tasks of this factory ended and what they needed. Counts come from each task's log on this machine.">
        <IconButton label="About these metrics" icon={<Icon name="info" />} />
      </Tooltip>
      <Tooltip text="Not built yet">
        <Button size="small" aria-disabled>
          <Icon name="dashboard" />
          Arrange
        </Button>
      </Tooltip>
    </Row>
  );
}

const noChoice = () => undefined;

/** What the numbers are narrowed by, and at the end of the row the range they are of. */
function Filters(props: { readonly workers: readonly string[] | undefined }) {
  const { range, worker, set } = useChoices();
  const all = [{ value: "", label: "All" }];
  const workers = [
    ...all,
    ...(props.workers ?? []).map((name) => ({ value: name, label: name })),
  ];
  return (
    <FilterRow
      end={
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

/** Why there is no number to show, where there is none. */
function NoNumbers(props: {
  readonly data: NumbersData;
  readonly address: string;
}) {
  const { data, address } = props;
  const { wider, finishedEver, unreadable, range } = data;
  if (unreadable !== undefined)
    return (
      <Unavailable
        what="The state of this factory cannot be read, so it has no numbers."
        next={unreadable.message}
      />
    );
  if (finishedEver === 0)
    return (
      <Empty
        what="No task of this factory has finished yet."
        next="The numbers count tasks that completed, failed or were cancelled. They appear here as tasks finish."
        action={<Command command={'ofs run "<what you want done>"'} />}
      />
    );
  const all = finishedEver.toLocaleString("en-US");
  const ever = `${all} ${finishedEver === 1 ? "task has" : "tasks have"} finished in this factory in all.`;
  const chosen = RANGES.find(({ value }) => value === range.kind);
  const where = (chosen?.label ?? range.label).toLowerCase();
  const next = RANGES.find(({ value }) => value === wider?.kind);
  if (wider === undefined || next === undefined)
    return (
      <Empty what={`No task finished in this range: ${where}.`} next={ever} />
    );
  const found = wider.tasks.toLocaleString("en-US");
  return (
    <Empty
      what={`No task finished in this range: ${where}.`}
      next={`${ever} ${found} of them finished in the range “${next.label.toLowerCase()}”.`}
      action={
        <ButtonLink
          text={`Show ${next.label.toLowerCase()}`}
          to={{
            kind: "inside",
            path: withChoice(address, { range: next.value }),
          }}
        />
      }
    />
  );
}

function TabBody(props: {
  readonly tab: Tab;
  readonly shown: Shown;
  readonly address: string;
}) {
  const { tab, shown, address } = props;
  const { data, loading } = shown;
  const none = !loading && (data.unreadable !== undefined || data.tasks === 0);
  return (
    <Stack>
      <Filters workers={loading ? [] : data.workers} />
      {none ? (
        <NoNumbers data={data} address={address} />
      ) : (
        <>
          <Headlines items={tab.headlines ?? []} shown={shown} />
          <Cards rows={tab.rows ?? []} shown={shown} />
          <MetricNote text="Counts come from each task's log on this machine. An underlined count opens the tasks behind it." />
        </>
      )}
    </Stack>
  );
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const { tab, range, split, worker, address, set } = useChoices();
  const answer = useQuery({
    ...metricsQuery(ask, factory, { range, split, worker }),
    // The numbers of the range before stay in place until those of the new one are here.
    placeholderData: keepPreviousData,
  });
  const { data: known, isError, dataUpdatedAt, isPlaceholderData } = answer;
  if (known === undefined && isError)
    return (
      <Unavailable
        what="The numbers of this factory cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui --next" />}
      />
    );
  const at = RANGES.find(({ value }) => value === range);
  const shown: Shown = {
    factory,
    data: known ?? PLACEHOLDER,
    range: (at?.label ?? "").toLowerCase(),
    previous: at?.previous ?? "",
    split,
    onSplit: (next) => set({ split: next }),
    loading: known === undefined || isPlaceholderData,
  };
  const built = TABS.filter(({ rows }) => rows !== undefined);
  const open = built.find(({ id }) => id === tab) ?? built[0];
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Tabs
        label="Kinds of measures"
        value={open?.id ?? ""}
        onChange={(next) => set({ tab: next === built[0]?.id ? "" : next })}
        items={TABS.map((one) => ({
          value: one.id,
          label: one.label,
          ...(one.rows === undefined
            ? { content: null, disabled: true, hint: "Not built yet" }
            : {
                content: <TabBody tab={one} shown={shown} address={address} />,
              }),
        }))}
      />
    </Content>
  );
}
