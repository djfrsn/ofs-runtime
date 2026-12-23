/** The parts of a tab of the Metrics page, each drawn from its entry in the registry. */
import type { ReactNode } from "react";
import { Button } from "../../kit/button.tsx";
import { Card, Section } from "../../kit/card.tsx";
import { Chart } from "../../kit/chart.tsx";
import { Disclosure } from "../../kit/disclosure.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Grid, Item, Stack } from "../../kit/layout.tsx";
import { Menu } from "../../kit/menu.tsx";
import type { Place } from "../../kit/place.ts";
import { Stat } from "../../kit/stat.tsx";
import { Table } from "../../kit/table.tsx";
import type { Column, TableRow } from "../../kit/table-order.ts";
import { Text } from "../../kit/text.tsx";
import type { Value } from "../../kit/value.tsx";
import { pageAddress } from "../../shell/address.ts";
import { SPLITS, type SplitId } from "./choices.ts";
import type { Measure, Part, Period } from "./measures.ts";
import type { GroupData, MeasureData, NumbersData } from "./reads.ts";
import { cellOf, wentFrom, written } from "./words.ts";

/** What a part is drawn from. */
export interface Shown {
  readonly factory: string;
  readonly data: NumbersData;
  /** What the period before is called: `the 90 days before`. Empty where there is none. */
  readonly before: string;
  readonly split: SplitId;
  readonly onSplit: (split: SplitId) => void;
  /** Laid out and not shown: the answer is awaited. */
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

const tasksWords = (count: number) =>
  count === 1 ? "1 task" : `${count.toLocaleString("en-US")} tasks`;

/** The tasks behind a number, as a cell: a link to them, or that there is none. */
function tasksCell(factory: string, { tasks }: MeasureData): Value {
  const to = tasksPlace(factory, tasks);
  const text = tasks.length === 0 ? "No task" : tasksWords(tasks.length);
  return to === undefined ? { type: "text", text } : { type: "link", text, to };
}

function Stats(props: {
  readonly measures: readonly Measure[];
  readonly shown: Shown;
}) {
  const { factory, data, before, loading } = props.shown;
  const { previous } = data;
  return (
    <Grid columns={3} gap="snug">
      {props.measures.map((measure) => {
        const now = measure.read(data.total);
        const was = previous && measure.read(previous.total).value;
        const to = tasksPlace(factory, now.tasks);
        return (
          <Item key={measure.id}>
            <Card>
              <Stat
                label={measure.label}
                value={now.value}
                text={written(measure.unit, now.value) ?? ""}
                detail={data.definitions[measure.id] ?? ""}
                {...(was !== undefined &&
                  before !== "" && {
                    before: {
                      text: written(measure.unit, was),
                      went: wentFrom(now.value, was),
                      in: before,
                    },
                  })}
                tasks={{ count: now.tasks.length, ...(to && { to }) }}
                {...(loading && {
                  state: { kind: "loading" },
                  holds: ["change", "tasks"],
                })}
              />
            </Card>
          </Item>
        );
      })}
    </Grid>
  );
}

/** A column of numbers is as wide as a number needs, and the names have the rest. */
const NUMBER = { type: "number", size: "small" } as const;

/** One row of a table of measures: its value, the value before, and the tasks behind it. */
interface Line {
  readonly id: string;
  readonly name: string;
  readonly unit: Measure["unit"];
  readonly now: MeasureData;
  readonly mean?: number | null | undefined;
  /** Undefined where the period before is not known. */
  readonly was: number | null | undefined;
}

function linesOf(
  part: Extract<Part, { kind: "table" }>,
  now: Period,
  before: Period | undefined,
): readonly Line[] {
  const measured = part.rows.map(
    (measure): Line => ({
      id: measure.id,
      name: measure.label,
      unit: measure.unit,
      now: measure.read(now.total),
      mean: measure.mean?.(now.total),
      was: before && measure.read(before.total).value,
    }),
  );
  const { named } = part;
  if (named === undefined) return measured;
  const earlier = before && named.read(before);
  const listed = named.read(now).map(
    (one): Line => ({
      id: `${named.id}:${one.name}`,
      name: one.name,
      unit: "count",
      now: one,
      // A thing that is not named in the period before was counted there, and came to none.
      was:
        earlier && (earlier.find(({ name }) => name === one.name)?.value ?? 0),
    }),
  );
  return [...measured, ...listed];
}

function Measures(props: {
  readonly part: Extract<Part, { kind: "table" }>;
  readonly shown: Shown;
}) {
  const { part, shown } = props;
  const { factory, data, loading } = shown;
  const lines = linesOf(part, data, data.previous);
  const counted = lines.every(({ unit }) => unit === "count");
  const compared = data.previous !== undefined && shown.before !== "";
  const meant = part.rows.some(({ mean }) => mean !== undefined);
  // Money with its unit needs more room than a count.
  const wide = counted ? NUMBER : ({ type: "number", size: "medium" } as const);
  const columns: readonly Column[] = [
    { id: "name", label: part.what, type: "text" },
    { id: "value", label: counted ? "Count" : "Value", ...wide },
    ...(meant ? [{ id: "mean", label: "For each task", ...NUMBER }] : []),
    ...(compared ? [{ id: "before", label: "Before", ...wide }] : []),
    { id: "tasks", label: "Tasks", type: "link", size: "small" },
  ];
  const rows = lines.map(
    (line): TableRow => ({
      id: line.id,
      cells: {
        name: { type: "text", text: line.name },
        value: cellOf(line.unit, line.now.value),
        ...(line.mean !== undefined && {
          mean: { type: "number", value: line.mean },
        }),
        ...(line.was !== undefined && { before: cellOf(line.unit, line.was) }),
        tasks: tasksCell(factory, line.now),
      },
    }),
  );
  const asked = data.denials.filter(
    ({ examples = [] }) => part.id === "denials" && examples.length > 0,
  );
  return (
    <Section title={part.title} look="list">
      <Stack gap="small">
        <Table
          label={part.title}
          columns={columns}
          rows={rows}
          uncut
          {...(loading && { state: { kind: "loading" } })}
          holds={Math.max(1, part.rows.length)}
          {...(part.empty !== undefined && { empty: part.empty })}
        />
        {asked.map(({ name, examples = [] }) => (
          <Disclosure
            key={name}
            title={name}
            beside={
              examples.length === 1
                ? "1 request as it was asked"
                : `${examples.length} requests as they were asked`
            }
          >
            <Stack gap="small">
              {examples.map((example) => (
                <Text key={example} kind="code" text={example} />
              ))}
            </Stack>
          </Disclosure>
        ))}
      </Stack>
    </Section>
  );
}

/** Every task of a group, each once: the tasks behind its row. */
const tasksOf = (group: GroupData): readonly string[] =>
  [
    ...new Set([
      ...group.completed.tasks,
      ...group.failed.tasks,
      ...group.cancelled.tasks,
    ]),
  ].toSorted();

function Split(props: {
  readonly part: Extract<Part, { kind: "split" }>;
  readonly shown: Shown;
}) {
  const { part, shown } = props;
  const { factory, data, split, onSplit, loading } = shown;
  const chosen = SPLITS.find(({ value }) => value === split) ?? SPLITS[0];
  // While another split is asked for, the groups shown are still those of the one before.
  const groups = data.split === split ? data.groups : [];
  const what = chosen.by.replace(/^./, (first) => first.toUpperCase());
  const columns: readonly Column[] = [
    { id: "name", label: what, type: "text" },
    { id: "tasks", label: "Tasks", ...NUMBER },
    ...part.listed.map(({ id, label }): Column => ({ id, label, ...NUMBER })),
  ];
  const rows = groups.map((group): TableRow => {
    const to = tasksPlace(factory, tasksOf(group));
    return {
      id: group.key,
      cells: {
        name: { type: "text", text: group.key },
        tasks: { type: "number", value: group.tasks },
        ...Object.fromEntries(
          part.listed.map((measure) => [
            measure.id,
            cellOf(measure.unit, measure.read(group).value),
          ]),
        ),
      },
      ...(to && { to }),
    };
  });
  let body: ReactNode = (
    <Text
      look="note"
      text="Choose worker, model or adapter to compare the tasks of each."
    />
  );
  if (split !== "none")
    body = (
      <Stack>
        <Chart
          title={`Tasks by ${chosen.by}, by how they ended`}
          axis={what}
          data={{
            kind: "stacked",
            categories: groups.map(({ key }) => key),
            series: part.drawn.map((measure) => ({
              label: measure.label,
              values: groups.map((group) => measure.read(group).value),
            })),
          }}
          {...(loading && { state: { kind: "loading" } })}
          empty="No task finished in this range."
        />
        <Table
          label={`Tasks by ${chosen.by}`}
          columns={columns}
          rows={rows}
          uncut
          {...(loading && { state: { kind: "loading" } })}
          holds={Math.max(1, groups.length)}
          empty="No task finished in this range."
        />
      </Stack>
    );
  return (
    <Section
      title="Split"
      look="list"
      action={
        <Menu
          label="Split the tasks by"
          trigger={
            <Button size="small">
              {chosen.label}
              <Icon name="open" />
            </Button>
          }
          choices={SPLITS.map(({ value, label }) => ({ value, label }))}
          value={split}
          onChoose={(next) =>
            onSplit(SPLITS.find(({ value }) => value === next)?.value ?? "none")
          }
        />
      }
    >
      {body}
    </Section>
  );
}

export function PartView(props: {
  readonly part: Part;
  readonly shown: Shown;
}) {
  const { part, shown } = props;
  if (part.kind === "stats")
    return <Stats measures={part.measures} shown={shown} />;
  if (part.kind === "table") return <Measures part={part} shown={shown} />;
  return <Split part={part} shown={shown} />;
}
