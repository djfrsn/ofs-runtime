/** The cards of a tab of the Metrics page, each drawn from its entry in the registry. */
import type { ReactNode } from "react";
import { InPlace } from "../../kit/data-state.tsx";
import { Grid, Item } from "../../kit/layout.tsx";
import { Figures, Kpi, MetricCard, NotBuiltWords } from "../../kit/metric.tsx";
import { BarRows, type Share, Shares } from "../../kit/metric-bars.tsx";
import { Segments } from "../../kit/metric-filter.tsx";
import {
  type FigureCell,
  type FigureColumn,
  type FigureRow,
  FigureTable,
  OpeningRows,
} from "../../kit/metric-table.tsx";
import type { Place } from "../../kit/place.ts";
import { pageAddress } from "../../shell/address.ts";
import { SPLITS, type SplitId } from "./choices.ts";
import type { Card, Headline, Measure } from "./measures.ts";
import { acrossFinished, CANCELLED, COMPLETED, FAILED } from "./measures.ts";
import type { GroupData, MeasureData, NumbersData } from "./reads.ts";
import { shiftOf, written } from "./words.ts";

/** What a card is drawn from. */
export interface Shown {
  readonly factory: string;
  readonly data: NumbersData;
  /** The range in words, in a sentence: `last 90 days`. */
  readonly range: string;
  /** What the period before is called: `previous 90 days`. Empty where there is none. */
  readonly previous: string;
  readonly split: SplitId;
  readonly onSplit: (split: SplitId) => void;
  /** The answer is awaited: nothing of it is shown. */
  readonly loading: boolean;
}

/**
 * A longer address is not written: a server reads no line of a request longer than a few thousand
 * letters, so a reload of it would fail. The number then stands without its link.
 */
const LONGEST_ADDRESS = 6000;

/** The Tasks page of the factory, narrowed to these tasks; nowhere for none, or for too many. */
export function tasksPlace(
  factory: string,
  ids: readonly string[],
): Place | undefined {
  if (ids.length === 0) return undefined;
  const query = new URLSearchParams({ ids: ids.join(",") });
  const path = `${pageAddress(factory, "tasks")}?${query.toString()}`;
  return path.length > LONGEST_ADDRESS ? undefined : { kind: "inside", path };
}

const several = (count: number) => count.toLocaleString("en-US");
const tasksWords = (count: number) =>
  count === 1 ? "1 task" : `${several(count)} tasks`;

/** The value before, said after what the number means, so that it stays in reach. */
function aboutOf(measure: Measure, shown: Shown, before: string | null) {
  const { definitions } = shown.data;
  const means = (measure.about ?? [measure.id])
    .map((id) => definitions[id] ?? "")
    .filter((text) => text !== "")
    .join(" ");
  if (shown.previous === "" || shown.data.previous === undefined) return means;
  const was = `${before ?? "Not recorded"} ${shown.previous === "yesterday" ? "yesterday" : `in the ${shown.previous}`}.`;
  return means === "" ? was : `${means} ${was}`;
}

/** The numbers a reader looks for first, each on a card of its own, four to a row. */
export function Headlines(props: {
  readonly items: readonly Headline[];
  readonly shown: Shown;
}) {
  const { shown } = props;
  const { data, factory, loading } = shown;
  const earlier = shown.previous === "" ? undefined : data.previous?.total;
  return (
    <Grid columns={props.items.length} gap="medium">
      {props.items.map((item) => {
        const now = item.read(data.total);
        const before = earlier === undefined ? null : item.read(earlier).value;
        return (
          <Kpi
            key={item.id}
            label={item.label}
            detail={
              loading ? "" : aboutOf(item, shown, written(item.unit, before))
            }
            value={written(item.unit, now.value)}
            to={
              item.unit === "count" ? tasksPlace(factory, now.tasks) : undefined
            }
            shift={
              earlier === undefined
                ? undefined
                : shiftOf(item, now.value, before, shown.previous)
            }
            note={item.note(data.total)}
            state={loading ? { kind: "loading" } : { kind: "ready" }}
            holds={shown.previous === "" ? ["note"] : ["shift", "note"]}
          />
        );
      })}
    </Grid>
  );
}

const figure = (factory: string, measure: MeasureData): FigureCell => ({
  kind: "figure",
  text: measure.value === null ? "–" : several(measure.value),
  to: tasksPlace(factory, measure.tasks),
});

/** How the tasks of a group ended, as the parts of a whole. */
const endedOf = (factory: string, group: GroupData): Share[] =>
  (
    [
      [COMPLETED, "ok"],
      [FAILED, "fail"],
      [CANCELLED, "off"],
    ] as const
  ).map(([measure, tone]) => {
    const { value, tasks } = measure.read(group);
    return {
      id: measure.id,
      label: measure.label,
      count: value ?? 0,
      tone,
      to: tasksPlace(factory, tasks),
    };
  });

const endedWords = (parts: readonly Share[]) =>
  parts
    .map(({ label, count }) => `${several(count)} ${label.toLowerCase()}`)
    .join(", ");

type SplitCard = Extract<Card, { kind: "split" }>;

/** The groups of the split the reader chose, a row each; the tasks together without a split. */
function SplitView(props: { readonly card: SplitCard; readonly shown: Shown }) {
  const { card, shown } = props;
  const { data, factory, split, loading } = shown;
  const chosen = SPLITS.find(({ value }) => value === split) ?? SPLITS[0];
  const title = chosen.by === "" ? "Tasks" : `Tasks by ${chosen.by}`;
  const what = chosen.by === "" ? "Tasks" : chosen.label;
  const columns: FigureColumn[] = [
    { id: "name", label: what },
    ...card.listed.map(({ id, label }) => ({ id, label, end: true })),
    { id: card.time.id, label: card.time.label, end: true },
    { id: "ended", label: "", said: "How they ended" },
  ];
  const groups = chosen.by === "" ? [data.total] : data.groups;
  const rows: FigureRow[] = groups.map((group) => {
    const ended = endedOf(factory, group);
    return {
      id: group.key,
      cells: {
        name:
          group.key === ""
            ? { kind: "text", text: "All tasks" }
            : { kind: "mono", text: group.key },
        ...Object.fromEntries(
          card.listed.map(({ id, read }) => [id, figure(factory, read(group))]),
        ),
        [card.time.id]: {
          kind: "text",
          text: written("duration", card.time.read(group).value) ?? "–",
        },
        ended: { kind: "shares", label: endedWords(ended), parts: ended },
      },
    };
  });
  return (
    <MetricCard
      title={title}
      under="Each task counted once"
      action={
        <Segments
          label="Split by"
          items={SPLITS.map(({ value, label }) => ({ value, label }))}
          value={split}
          onChoose={(next) => {
            const to = SPLITS.find(({ value }) => value === next);
            if (to !== undefined) shown.onSplit(to.value);
          }}
        />
      }
      foot={
        chosen.by === ""
          ? "Choose worker, model or adapter to compare the tasks of each."
          : `The ${chosen.by} of the task's last stage turn. A task with none recorded is counted as not recorded.`
      }
    >
      {loading ? (
        <InPlace state={{ kind: "loading" }} empty="" />
      ) : (
        <FigureTable
          label={title}
          columns={columns}
          rows={rows}
          empty="No task finished in this range."
        />
      )}
    </MetricCard>
  );
}

/** The sentence at a card's foot, and after it the design's link that is not built. */
const footOf = (foot: string | undefined, notBuilt: string | undefined) =>
  foot === undefined ? undefined : (
    <>
      {foot}
      {notBuilt !== undefined && (
        <>
          {" "}
          <NotBuiltWords text={notBuilt} />
        </>
      )}
    </>
  );

function body(card: Exclude<Card, SplitCard>, shown: Shown): ReactNode {
  const { data, factory } = shown;
  const { total } = data;
  if (card.kind === "shares")
    return (
      <Shares
        parts={card.parts.map(({ measure, tone }) => {
          const { value, tasks } = measure.read(total);
          return {
            id: measure.id,
            label: measure.label,
            count: value ?? 0,
            tone,
            to: tasksPlace(factory, tasks),
          };
        })}
      />
    );
  if (card.kind === "figures")
    return (
      <Figures
        items={card.items.map((item) => ({
          name: item.label,
          value: written(item.unit, item.read(total).value),
        }))}
      />
    );
  if (card.kind === "table")
    return (
      <FigureTable
        label={card.title}
        columns={[
          { id: "name", label: card.what },
          { id: "count", label: "Count", end: true },
          { id: "each", label: "Per task", end: true },
        ]}
        rows={card.rows.map((row) => ({
          id: row.id,
          cells: {
            name: { kind: "text", text: row.label },
            count: figure(factory, row.read(total)),
            each: {
              kind: "quiet",
              text: written("rate", row.each(total)) ?? "–",
            },
          },
        }))}
        empty="No intervention."
      />
    );
  if (card.kind === "bars")
    return (
      <BarRows
        label={card.title}
        rows={card.read(data).map(({ name, value, tasks }) => ({
          id: name,
          name,
          count: card.count === "tasks" ? tasks.length : (value ?? 0),
          to: tasksPlace(factory, tasks),
        }))}
        {...(card.tone !== undefined && { tone: card.tone })}
        {...(card.names !== undefined && { names: card.names })}
        empty={card.empty}
      />
    );
  return (
    <OpeningRows
      head={["Kind of request", "Denied", "In"]}
      rows={data.denials.map(({ name, value, tasks, examples = [] }) => ({
        id: name,
        name,
        count: several(value ?? 0),
        to: tasksPlace(factory, tasks),
        within: tasksWords(tasks.length),
        lines: examples,
      }))}
      open={data.denials.slice(0, 1).map(({ name }) => name)}
      empty="No request of an agent was refused."
    />
  );
}

/** The line under a card's title. */
function underOf(card: Exclude<Card, SplitCard>, shown: Shown) {
  const { data } = shown;
  if (card.kind === "figures") return card.under(data.total);
  // The same words as the headline's: every intervention across the finished tasks.
  if (card.kind === "table") return acrossFinished(data.total);
  if (card.kind === "denials") {
    const refused = data.denials.reduce(
      (sum, { value }) => sum + (value ?? 0),
      0,
    );
    const tasks = new Set(data.denials.flatMap((denial) => denial.tasks)).size;
    return `${several(refused)} refused ${refused === 1 ? "request" : "requests"} in ${tasksWords(tasks)}`;
  }
  return card.under;
}

function CardView(props: { readonly card: Card; readonly shown: Shown }) {
  const { card, shown } = props;
  if (card.kind === "split") return <SplitView card={card} shown={shown} />;
  const foot =
    card.kind === "table"
      ? `Per finished task, ${shown.range}.`
      : card.kind === "shares"
        ? undefined
        : footOf(
            card.foot,
            card.kind === "denials" ? undefined : card.notBuilt,
          );
  return (
    <MetricCard
      title={card.title}
      under={shown.loading ? undefined : underOf(card, shown)}
      foot={foot}
    >
      {shown.loading ? (
        <InPlace state={{ kind: "loading" }} empty="" />
      ) : (
        body(card, shown)
      )}
    </MetricCard>
  );
}

/** The cards of a tab, row by row, each as wide as its share of the row. */
export const Cards = (props: {
  readonly rows: readonly (readonly Card[])[];
  readonly shown: Shown;
}) => (
  <Grid columns={24} gap="medium">
    {props.rows.flat().map((card) => (
      <Item key={card.id} span={card.span}>
        <CardView card={card} shown={props.shown} />
      </Item>
    ))}
  </Grid>
);
