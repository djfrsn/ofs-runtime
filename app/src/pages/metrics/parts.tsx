/** The cards of a tab of the Metrics page, each drawn from its entry in the registry. */
import type { ReactNode } from "react";
import { commandClass } from "../../../../src/model/commands.ts";
import { AgentMark } from "../../kit/agent-mark.tsx";
import { Held, InPlace } from "../../kit/data-state.tsx";
import { Grid, Item } from "../../kit/layout.tsx";
import { Figures, MetricCard } from "../../kit/metric.tsx";
import { BarRows, type Share, Shares } from "../../kit/metric-bars.tsx";
import { Segments } from "../../kit/metric-filter.tsx";
import {
  type FigureCell,
  type FigureColumn,
  type FigureRow,
  FigureTable,
  OpeningRows,
} from "../../kit/metric-table.tsx";
import { Link } from "../../kit/link.tsx";
import type { Place } from "../../kit/place.ts";
import { pageAddress } from "../../shell/address.ts";
import { SPLITS, type SplitId } from "./choices.ts";
import type { Card, CardLink } from "./measures.ts";
import { CANCELLED, COMPLETED, FAILED } from "./measures.ts";
import type { GroupData, MeasureData, NumbersData } from "./reads.ts";
import { NOT_RECORDED, workerCell, written, modelCell } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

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

/**
 * The Tasks page of the factory, narrowed to these tasks; nowhere for none, or for too many. With
 * an order it is the list in that order, whatever the reader's own choice of list or board.
 */
export function tasksPlace(
  factory: string,
  ids: readonly string[],
  sort?: CardLink["sort"],
): Place | undefined {
  if (ids.length === 0) return undefined;
  const query = new URLSearchParams({
    ids: ids.join(","),
    ...(sort !== undefined && { sort, view: "list" }),
  });
  const path = `${pageAddress(factory, "tasks")}?${query.toString()}`;
  return path.length > LONGEST_ADDRESS ? undefined : { kind: "inside", path };
}

const several = (count: number) => count.toLocaleString("en-US");
const tasksWords = (count: number) =>
  count === 1 ? "1 task" : `${several(count)} tasks`;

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
            : chosen.by === "worker"
              ? workerCell(group.key)
              : chosen.by === "model"
                ? modelCell(group.key)
                : {
                    kind: "mono",
                    text: group.key,
                    before: chosen.by === "adapter" &&
                      group.key !== NOT_RECORDED && (
                        <AgentMark adapter={group.key} />
                      ),
                  },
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

/** The sentence at a card's foot, and after it the link to its tasks, where there are any. */
function footOf(card: Exclude<Card, SplitCard>, shown: Shown): ReactNode {
  if (card.kind === "shares") return undefined;
  if (card.kind === "denials" || card.link === undefined) return card.foot;
  const { text, sort, read } = card.link;
  const to = tasksPlace(shown.factory, read(shown.data.total), sort);
  return (
    <>
      {card.foot}
      {!shown.loading && to !== undefined && (
        <>
          {" "}
          <Link text={text} to={to} small />
        </>
      )}
    </>
  );
}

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
  if (card.kind === "bars")
    return (
      <BarRows
        label={card.title}
        rows={(card.read(data) ?? []).map(({ name, value, tasks }) => ({
          id: name,
          name: card.of === "stages" ? stageName(name) : name,
          known: name,
          count: card.count === "tasks" ? tasks.length : (value ?? 0),
          to: tasksPlace(factory, tasks),
        }))}
        {...(card.tone !== undefined && { tone: card.tone })}
        {...(card.names !== undefined && { names: card.names })}
        empty={card.read(data) === undefined ? "Not recorded" : card.empty}
      />
    );
  return (
    <OpeningRows
      head={["Kind of request", "Denied", "In"]}
      rows={data.denials.map((denial) => ({
        id: denial.name,
        name: denial.name,
        count: several(denial.value ?? 0),
        to: tasksPlace(factory, denial.tasks),
        within: tasksWords(denial.tasks.length),
        lines: [
          ...(denial.reasons ?? []).map(
            ({ reason, count }) => `${several(count)} × ${reason}`,
          ),
          ...(denial.examples ?? []),
        ],
        // A row of commands has their class as its name; any other row has the titles of tools.
        commands: (denial.examples ?? []).filter(
          (asked) => commandClass(asked) === denial.name,
        ),
      }))}
      empty="No request of an agent was refused."
    />
  );
}

/** The line under a card's title. */
function underOf(card: Exclude<Card, SplitCard>, shown: Shown) {
  const { data } = shown;
  if (card.kind === "figures") return card.under(data.total);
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
  const under = underOf(card, shown);
  return (
    <MetricCard
      title={card.title}
      under={
        shown.loading && under !== undefined ? <Held>{under}</Held> : under
      }
      foot={footOf(card, shown)}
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
  <Grid columns={24} gap="medium" wraps>
    {props.rows.flat().map((card) => (
      <Item key={card.id} span={card.span}>
        <CardView card={card} shown={props.shown} />
      </Item>
    ))}
  </Grid>
);
