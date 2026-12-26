/**
 * The tab of one group of a plugin's measures, drawn with the cards and charts of the page: a number
 * with its change for each measure, the sums that are parts of one whole as stacked bars, the shares
 * as rolling rates, and a table with a trend for each row. A number leads to the tasks behind it,
 * which are listed on the tab itself. What is here is what the plugin declared; every number is the
 * server's, and the tab says who gave the values and how old they are.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Chart } from "../../kit/chart.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, InPlace, Unavailable } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Kpi, KpiRow, MetricCard, MetricNote } from "../../kit/metric.tsx";
import { Segments } from "../../kit/metric-filter.tsx";
import {
  type FigureCell,
  type FigureColumn,
  type FigureRow,
  FigureTable,
} from "../../kit/metric-table.tsx";
import type { Place } from "../../kit/place.ts";
import { useServices } from "../../shell/services.ts";
import { CLOSED, RANGES, SPLITS, useChoices, withChoice } from "./choices.ts";
import { Filters } from "./head.tsx";
import type { GroupPlace } from "./measures.ts";
import { type Shown, TasksBehind } from "./plugin-behind.tsx";
import { type PluginMeasureData, pluginMeasuresQuery } from "./plugin-reads.ts";
import { madeOf, scaleOf, sourceText } from "./plugin-words.ts";
import { weekName } from "./spend-words.ts";
import { shiftOf, workerCell, written, modelCell } from "./words.ts";

/** Where the tasks behind a number are listed: this tab, with the number opened. */
function useOpening() {
  const { address } = useChoices();
  return (measure: PluginMeasureData, row = ""): Place => ({
    kind: "inside",
    path: withChoice(address, { measure: measure.id, row }),
  });
}

/** The number of a measure, its change, and how many tasks are in it and are not. */
function Numbers({ shown }: { readonly shown: Shown }) {
  const { data, previous, loading } = shown;
  const opening = useOpening();
  return (
    <KpiRow>
      {data.measures.map((measure) => (
        <Kpi
          key={measure.id}
          label={measure.label}
          detail={measure.about}
          value={written(measure.unit, measure.value)}
          to={opening(measure)}
          shift={
            measure.previous === undefined
              ? undefined
              : shiftOf(
                  measure,
                  measure.value,
                  measure.previous.value,
                  previous,
                )
          }
          note={madeOf(measure)}
          state={{ kind: loading ? "loading" : "ready" }}
          holds={["shift", "note"]}
        />
      ))}
    </KpiRow>
  );
}

const EMPTY = "No task has a value in this range.";

/** One chart of the days or the weeks of the range, of measures of one unit. */
function DaysCard(props: {
  readonly title: string;
  readonly under: string;
  readonly kind: "stacked" | "line";
  readonly measures: readonly PluginMeasureData[];
  readonly read: (point: PluginMeasureData["points"][number]) => number | null;
  readonly shown: Shown;
}) {
  const { title, kind, measures, read, shown } = props;
  const [first] = measures;
  if (first === undefined) return null;
  const values = measures.map(({ points }) => points.map(read));
  const known = values.flat().some((value) => value !== null);
  const scale = scaleOf(first.unit, values.flat());
  return (
    <MetricCard title={title} under={props.under}>
      <Chart
        title={title}
        titled={false}
        axis={shown.data.step === "day" ? "Day" : "Week from"}
        {...(scale.unit !== undefined && { unit: scale.unit })}
        data={{
          kind,
          categories: known ? first.points.map(({ day }) => weekName(day)) : [],
          series: measures.map(({ label }, at) => ({
            label,
            values: (values[at] ?? []).map(scale.of),
          })),
        }}
        state={{ kind: shown.loading ? "loading" : "ready" }}
        empty={EMPTY}
      />
    </MetricCard>
  );
}

function Charts({ shown }: { readonly shown: Shown }) {
  const { measures, step } = shown.data;
  const stacks = [
    ...new Set(
      measures.flatMap(({ stack }) => (stack === undefined ? [] : [stack])),
    ),
  ];
  const shares = measures.filter(({ aggregate }) => aggregate === "share");
  const [first] = shares;
  return (
    <>
      {stacks.map((stack) => (
        <DaysCard
          key={stack}
          title={stack}
          under={`For each ${step}, by the UTC day a task is counted on`}
          kind="stacked"
          measures={measures.filter((measure) => measure.stack === stack)}
          read={({ value }) => value}
          shown={shown}
        />
      ))}
      {first !== undefined && (
        <DaysCard
          title={
            shares.length === 1 ? `${first.label}, 7-day rate` : "7-day rates"
          }
          under={
            step === "day"
              ? "Each day over the seven that end with it"
              : "Each week over its seven days"
          }
          kind="line"
          measures={shares}
          read={({ rolling }) => rolling}
          shown={shown}
        />
      )}
    </>
  );
}

const trendOf = (
  { unit }: PluginMeasureData,
  values: readonly (number | null)[],
): FigureCell => ({
  kind: "trend",
  values: values.map(scaleOf(unit, values).of),
});

/** A number, which leads to its tasks; without one they say why there is none. */
const figure = (text: string | null, to: Place): FigureCell => ({
  kind: "figure",
  text: text ?? "No value",
  to,
});

interface Rows {
  readonly columns: FigureColumn[];
  readonly rows: FigureRow[];
}

/** A row for each measure: its number, the one before, and how it went. */
function measureRows(
  measures: readonly PluginMeasureData[],
  opening: ReturnType<typeof useOpening>,
): Rows {
  const compared = measures.some(({ previous }) => previous !== undefined);
  return {
    columns: [
      { id: "name", label: "Measure" },
      { id: "value", label: "This period", end: true },
      ...(compared ? [{ id: "before", label: "Before", end: true }] : []),
      { id: "tasks", label: "Tasks", end: true },
      { id: "without", label: "No value", end: true },
      { id: "trend", label: "Trend" },
    ],
    rows: measures.map((measure) => ({
      id: measure.id,
      cells: {
        name: { kind: "text", text: measure.label },
        value: figure(written(measure.unit, measure.value), opening(measure)),
        before: {
          kind: "text",
          text: written(measure.unit, measure.previous?.value ?? null) ?? "–",
        },
        tasks: { kind: "text", text: String(measure.counted) },
        without: { kind: "text", text: String(measure.without) },
        trend: trendOf(measure, measure.trend),
      },
    })),
  };
}

/** A row for each worker, model or adapter: its number of each measure that has the split. */
function groupRows(
  measures: readonly PluginMeasureData[],
  { by, label: named }: { readonly by: string; readonly label: string },
  opening: ReturnType<typeof useOpening>,
): Rows {
  const keys = [
    ...new Set(
      measures.flatMap(({ groups = [] }) => groups.map(({ key }) => key)),
    ),
  ];
  const [first] = measures;
  return {
    columns: [
      { id: "name", label: named },
      ...measures.map(({ id, label }) => ({ id, label, end: true })),
      { id: "trend", label: `Trend of ${first?.label ?? ""}` },
    ],
    rows: keys.map((key) => {
      const own = (measure: PluginMeasureData) =>
        measure.groups?.find((group) => group.key === key);
      return {
        id: key,
        cells: {
          name:
            by === "worker"
              ? workerCell(key)
              : by === "model"
                ? modelCell(key)
                : { kind: "mono", text: key },
          ...Object.fromEntries(
            measures.map((measure) => [
              measure.id,
              figure(
                written(measure.unit, own(measure)?.value ?? null),
                opening(measure, key),
              ),
            ]),
          ),
          ...(first !== undefined && {
            trend: trendOf(first, own(first)?.trend ?? []),
          }),
        },
      };
    }),
  };
}

/** Every measure under the other, or the groups of the split the reader chose, with a trend each. */
function RowsCard({ shown }: { readonly shown: Shown }) {
  const { data, loading } = shown;
  const { split, set } = useChoices();
  const opening = useOpening();
  const { measures } = data;
  const offered = SPLITS.filter(
    ({ value }) =>
      value === "none" ||
      measures.some(({ splits }) => splits.some((one) => one === value)),
  );
  // A split no measure has shows the measures: the page opens on one of the runtime's own.
  const chosen = offered.find(({ value }) => value === split) ?? SPLITS[0];
  const having = measures.filter(({ splits }) =>
    splits.some((one) => one === chosen.value),
  );
  const { columns, rows } =
    having.length === 0
      ? measureRows(measures, opening)
      : groupRows(having, chosen, opening);
  const title = having.length === 0 ? "All measures" : `By ${chosen.by}`;
  const others = measures.filter((measure) => !having.includes(measure));
  return (
    <MetricCard
      title={title}
      under={shown.range}
      action={
        offered.length > 1 && (
          <Segments
            label="Split by"
            items={offered.map(({ value, label }) => ({ value, label }))}
            value={chosen.value}
            onChoose={(next) => {
              const to = offered.find(({ value }) => value === next);
              if (to !== undefined) set({ split: to.value, ...CLOSED });
            }}
          />
        )
      }
      foot={
        having.length === 0 || others.length === 0
          ? undefined
          : `Not split by ${chosen.by}: ${others.map(({ label }) => label).join(", ")}.`
      }
    >
      {loading ? (
        <InPlace state={{ kind: "loading" }} empty="" />
      ) : (
        <FigureTable
          label={title}
          columns={columns}
          rows={rows}
          empty={EMPTY}
        />
      )}
    </MetricCard>
  );
}

function Body(props: { readonly shown: Shown; readonly group: GroupPlace }) {
  const { shown, group } = props;
  const { measure } = useChoices();
  const { data, loading } = shown;
  return (
    <Stack>
      <Filters automations={data.automations} workers={data.workers} />
      {data.unreadable !== undefined ? (
        <Unavailable
          what="The state of this factory cannot be read, so it has no numbers."
          next={data.unreadable.message}
        />
      ) : (
        <>
          <Numbers shown={shown} />
          {measure !== "" && <TasksBehind shown={shown} group={group} />}
          <Charts shown={shown} />
          <RowsCard shown={shown} />
        </>
      )}
      {!loading && <MetricNote text={sourceText(data)} />}
    </Stack>
  );
}

/** Of a tab: what a plugin that answers no more leaves is shown, with a line that says from when. */
export function PluginTab(props: {
  readonly factory: string;
  readonly group: GroupPlace;
}) {
  const { factory, group } = props;
  const { ask } = useServices();
  const { range, split, automation, worker } = useChoices();
  const answer = useQuery({
    ...pluginMeasuresQuery(ask, factory, group, {
      range,
      split,
      automation,
      worker,
    }),
    // The numbers of the range before stay in place until those of the new one are here.
    placeholderData: keepPreviousData,
  });
  const { data, isError, dataUpdatedAt, isPlaceholderData } = answer;
  if (data === undefined)
    return isError ? (
      <Unavailable
        what={`The numbers of ${group.plugin} cannot be read.`}
        next="The rest of this page does not depend on it. What is wrong with the plugin is said by:"
        action={<Command command={`ofs plugin doctor ${group.plugin}`} />}
      />
    ) : (
      <InPlace state={{ kind: "loading" }} empty="" />
    );
  const at = RANGES.find(({ value }) => value === range);
  const shown: Shown = {
    factory,
    data,
    range: at?.label ?? "",
    previous: at?.previous ?? "",
    loading: isPlaceholderData,
  };
  const lastGood = isError
    ? new Date(dataUpdatedAt)
    : data.state === "stale" && data.at !== undefined
      ? new Date(data.at)
      : undefined;
  return (
    <Content
      state={
        lastGood === undefined ? { kind: "ready" } : { kind: "stale", lastGood }
      }
    >
      <Body shown={shown} group={group} />
    </Content>
  );
}
