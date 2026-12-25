/**
 * Metrics: how the tasks of one factory ended over a range and what they needed, laid out as the
 * design's board has its Reliability tab. Its tabs, cards and measures come from a registry
 * (`measures.ts`). It reads and changes nothing; a number leads to the tasks behind it.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, InPlace, Unavailable } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Comparison } from "../../kit/metric-filter.tsx";
import { MetricNote } from "../../kit/metric.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { Autonomy, AutonomyKinds } from "./autonomy.tsx";
import { RANGES, UNNARROWED, useChoices, withChoice } from "./choices.ts";
import { Filters, TabRow, useTabs } from "./head.tsx";
import { FIRST_TAB, isBuilt, type Tab } from "./measures.ts";
import { Cards, type Shown } from "./parts.tsx";
import { PLACEHOLDER } from "./placeholder.ts";
import { metricsQuery, type NumbersData } from "./reads.ts";
import { SpendTabs } from "./spend-tabs.tsx";

/** What draws a plugin's tab is loaded only by who opens one. */
const PluginTab = lazy(async () => ({
  default: (await import("./plugin-tab.tsx")).PluginTab,
}));

/** Why there is no number to show, where there is none. */
function NoNumbers(props: {
  readonly data: NumbersData;
  readonly address: string;
}) {
  const { data, address } = props;
  const { automation, worker } = useChoices();
  const narrowed = automation !== "" || worker !== "";
  const { wider, finishedEver, unreadable, range } = data;
  if (unreadable !== undefined)
    return (
      <Unavailable
        what="The state of this factory cannot be read, so it has no numbers."
        next={unreadable.message}
      />
    );
  // The server counts what the filters leave: of a factory's other tasks this says nothing.
  if (finishedEver === 0 && narrowed)
    return (
      <Empty
        what="No task that matches the filters has finished yet."
        next="The numbers count only the tasks of the automation and the worker chosen above."
        action={
          <ButtonLink
            text="Show every task"
            to={{ kind: "inside", path: withChoice(address, UNNARROWED) }}
          />
        }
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
  const which = narrowed ? "that match the filters" : "in this factory";
  const ever = `Tasks ${which} that have finished in all: ${all}.`;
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
      next={`${ever} Of them ${found} finished in the range “${next.label.toLowerCase()}”.`}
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
  const { compare, set } = useChoices();
  const comparable = loading || data.previous !== undefined;
  const none = !loading && (data.unreadable !== undefined || data.tasks === 0);
  return (
    <Stack gap={tab.autonomy === undefined ? "medium" : "large"}>
      <Filters
        automations={loading ? [] : data.automations}
        workers={loading ? [] : data.workers}
        beside={
          tab.autonomy !== undefined && (
            <Comparison
              with={comparable ? shown.previous : ""}
              on={compare}
              onChange={(on) => set({ compare: on })}
            />
          )
        }
      />
      {none ? (
        <NoNumbers data={data} address={address} />
      ) : (
        <>
          {tab.autonomy !== undefined && (
            <Autonomy shown={shown} compare={compare} address={address} />
          )}
          <Stack>
            {tab.autonomy !== undefined && (
              <AutonomyKinds shown={shown} compare={compare} />
            )}
            <Cards rows={tab.rows ?? []} shown={shown} />
            <MetricNote text="Counts come from each task's log on this machine. An underlined count opens the tasks behind it." />
          </Stack>
        </>
      )}
    </Stack>
  );
}

/** A tab of the numbers of how the tasks ended (`/api/numbers`). */
function NumbersTabs(props: { readonly factory: string; readonly open: Tab }) {
  const { factory, open } = props;
  const { ask } = useServices();
  const { range, split, automation, worker, address, set } = useChoices();
  const answer = useQuery({
    ...metricsQuery(ask, factory, { range, split, automation, worker }),
    // The numbers of the range before stay in place until those of the new one are here.
    placeholderData: keepPreviousData,
  });
  const { data: known, isError, dataUpdatedAt, isPlaceholderData } = answer;
  if (known === undefined && isError)
    return (
      <TabRow factory={factory} open={open}>
        <Unavailable
          what="The numbers of this factory cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
        />
      </TabRow>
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
  return (
    <TabRow factory={factory} open={open}>
      <Content
        state={
          isError
            ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
            : { kind: "ready" }
        }
      >
        <TabBody tab={open} shown={shown} address={address} />
      </Content>
    </TabRow>
  );
}

export function Page({ factory }: PageProps) {
  const { tab } = useChoices();
  const { tabs, awaited } = useTabs(factory);
  const built = tabs.filter(isBuilt);
  const open =
    built.find(({ id }) => id === tab) ??
    built.find(({ id }) => id === FIRST_TAB);
  if (open === undefined) return null;
  const loading = <InPlace state={{ kind: "loading" }} empty="" />;
  // The address names a tab of a plugin, and which plugins there are is not known yet.
  if (awaited && open.id !== tab && tab.includes("/")) return loading;
  if (open.group !== undefined)
    return (
      <TabRow factory={factory} open={open}>
        <Suspense fallback={loading}>
          <PluginTab key={open.id} factory={factory} group={open.group} />
        </Suspense>
      </TabRow>
    );
  return open.spend === true ? (
    <SpendTabs factory={factory} open={open} />
  ) : (
    <NumbersTabs factory={factory} open={open} />
  );
}
