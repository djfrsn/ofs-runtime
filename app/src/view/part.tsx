/**
 * One component of a plugin's view, drawn with the kit. Three steps by what a component holds, each
 * of which hands on what is not its own: others, small content, data.
 */
import { type ReactNode, useState } from "react";
import { Card, Divider, Section } from "../kit/card.tsx";
import type { ChartData } from "../kit/chart-data.ts";
import { Chart } from "../kit/chart.tsx";
import { Command } from "../kit/command.tsx";
import { ChoiceFilter, RangeFilter } from "../kit/filter.tsx";
import { KeyValue } from "../kit/key-value.tsx";
import { Grid, Item, Row, Split, Stack } from "../kit/layout.tsx";
import { Link } from "../kit/link.tsx";
import { Badge } from "../kit/pill.tsx";
import { Progress } from "../kit/progress.tsx";
import { Stat } from "../kit/stat.tsx";
import { StateWord } from "../kit/state-word.tsx";
import { Table } from "../kit/table.tsx";
import { Tabs } from "../kit/tabs.tsx";
import { Heading, Text } from "../kit/text.tsx";
import { Timeline } from "../kit/timeline.tsx";
import type { Landmark } from "./landmarks.ts";
import {
  ANY,
  type Chosen,
  chartLeft,
  type Narrowing,
  rowsLeft,
} from "./narrow.ts";
import type { PartOf, ViewComponent } from "./types.ts";

export type Level = 2 | 3 | 4;

export const below = (level: Level): Level => (level === 2 ? 3 : 4);

/** What every component of one view is drawn with. */
export interface Around {
  readonly plugin: string;
  /** The level of a heading here. */
  readonly level: Level;
  /** The name of a landmark, which no other of the view has. */
  readonly nameOf: (part: Landmark) => string;
  readonly chosen: Chosen;
  readonly choose: (chosen: Chosen) => void;
  readonly narrowings: readonly Narrowing[];
}

interface Drawn<Component> {
  readonly part: Component;
  readonly around: Around;
}

/** With more rows than this a table is paged. */
const ROWS_A_PAGE = 10;

/** Each component with its place, which names it: a view is replaced whole, never reordered. */
const placed = (parts: readonly ViewComponent[]) => [...parts.entries()];

/** Components one below the other. */
export function Parts(props: {
  readonly parts: readonly ViewComponent[];
  readonly around: Around;
  readonly gap?: "small" | "medium" | "large";
}) {
  return (
    <Stack gap={props.gap ?? "medium"}>
      {placed(props.parts).map(([place, part]) => (
        <Part key={place} part={part} around={props.around} />
      ))}
    </Stack>
  );
}

function TabsPart({ part, around }: Drawn<PartOf<"tabs">>) {
  const [chosen, choose] = useState("0");
  // A tab may have gone since it was chosen.
  const value = Number(chosen) < part.items.length ? chosen : "0";
  return (
    <Tabs
      label={part.label}
      value={value}
      onChange={choose}
      items={[...part.items.entries()].map(([place, { label, children }]) => ({
        value: String(place),
        label,
        content: <Parts parts={children} around={around} />,
      }))}
    />
  );
}

/** The components that hold others. */
function Part({ part, around }: Drawn<ViewComponent>): ReactNode {
  switch (part.type) {
    case "stack":
      return (
        <Parts
          parts={part.children}
          around={around}
          gap={part.gap ?? "medium"}
        />
      );
    case "row":
      return (
        <Row gap={part.gap ?? "medium"}>
          {placed(part.children).map(([place, child]) => {
            const size = part.sizes?.[place];
            return (
              <Item key={place} {...(size !== undefined && { size })}>
                <Part part={child} around={around} />
              </Item>
            );
          })}
        </Row>
      );
    case "grid":
      return (
        <Grid columns={part.columns} gap={part.gap ?? "medium"}>
          {placed(part.children).map(([place, child]) => (
            <Item key={place} span={part.spans?.[place] ?? 1}>
              <Part part={child} around={around} />
            </Item>
          ))}
        </Grid>
      );
    case "split": {
      const pane = (place: number) => (
        <Parts
          key={place}
          parts={part.children.slice(place, place + 1)}
          around={around}
        />
      );
      return (
        <Split first={part.first ?? "medium"} panes={[pane(0), pane(1)]} />
      );
    }
    case "section":
      return (
        <Section
          title={part.title}
          level={around.level}
          name={around.nameOf(part)}
        >
          <Parts
            parts={part.children}
            around={{ ...around, level: below(around.level) }}
          />
        </Section>
      );
    case "card":
      return (
        <Card>
          <Parts parts={part.children} around={around} />
        </Card>
      );
    case "tabs":
      return <TabsPart part={part} around={around} />;
    default:
      return <Small part={part} around={around} />;
  }
}

type SmallPart = Exclude<
  ViewComponent,
  {
    type: "stack" | "row" | "grid" | "split" | "section" | "card" | "tabs";
  }
>;

function Small({ part, around }: Drawn<SmallPart>): ReactNode {
  switch (part.type) {
    case "divider":
      return <Divider />;
    case "heading":
      return <Heading text={part.text} level={around.level} look="card" />;
    case "text":
      return part.kind === "code" ? (
        <Command command={part.text} />
      ) : (
        <Text text={part.text} />
      );
    // In a row, so that a stack does not draw them as wide as itself.
    case "badge":
      return (
        <Row>
          <Badge text={part.text} />
        </Row>
      );
    case "status":
      return (
        <Row>
          <StateWord tone={part.tone} word={part.word} />
        </Row>
      );
    case "link":
      return (
        <Row>
          <Link text={part.text} to={part.to} />
        </Row>
      );
    case "progress":
      return (
        <Progress label={part.label} done={part.done} total={part.total} />
      );
    case "unknown":
      return (
        <Text text={`This control room has no component “${part.name}”.`} />
      );
    default:
      return <Data part={part} around={around} />;
  }
}

type DataPart = PartOf<
  "keyvalue" | "stat" | "table" | "timeline" | "chart" | "filter"
>;

/** Why nothing is shown: the filters took it all, or the plugin's own words. */
const emptyOf = (left: number, given: number, empty: string | undefined) => {
  if (left === 0 && given > 0)
    return { empty: "Nothing is left by the filters" };
  return empty === undefined ? {} : { empty };
};

function Data({ part, around }: Drawn<DataPart>): ReactNode {
  switch (part.type) {
    case "keyvalue":
      return <KeyValue {...part} />;
    case "stat":
      return <Stat {...part} />;
    case "table": {
      const rows = rowsLeft(part, around.narrowings);
      return (
        <Table
          label={part.label}
          columns={part.columns}
          rows={rows}
          {...(part.rows.length > ROWS_A_PAGE && { pageSize: ROWS_A_PAGE })}
          {...emptyOf(rows.length, part.rows.length, part.empty)}
        />
      );
    }
    case "timeline":
      return (
        <Timeline
          label={around.nameOf(part)}
          rows={part.rows.map((row) => ({ ...row, from: around.plugin }))}
          {...emptyOf(0, 0, part.empty)}
        />
      );
    case "chart":
      return <ChartPart part={part} around={around} />;
    case "filter":
      return <FilterPart part={part} around={around} />;
  }
}

const countOf = (data: ChartData) =>
  data.kind === "distribution" ? data.bins.length : data.categories.length;

function ChartPart({ part, around }: Drawn<PartOf<"chart">>) {
  const data = chartLeft(part, around.narrowings);
  return (
    <Chart
      title={part.title}
      axis={part.axis}
      data={data}
      {...(part.unit !== undefined && { unit: part.unit })}
      {...emptyOf(countOf(data), countOf(part.data), part.empty)}
    />
  );
}

function FilterPart({ part, around }: Drawn<PartOf<"filter">>) {
  const { label, field, by } = part;
  const { chosen, choose } = around;
  if (by.kind === "choice")
    return (
      <ChoiceFilter
        label={label}
        options={by.options}
        value={chosen.choices[field] ?? null}
        onChange={(choice) =>
          choose({
            ...chosen,
            choices: { ...chosen.choices, [field]: choice },
          })
        }
      />
    );
  return (
    <RangeFilter
      label={label}
      {...(by.unit !== undefined && { unit: by.unit })}
      value={chosen.ranges[field] ?? ANY}
      onChange={(range) =>
        choose({ ...chosen, ranges: { ...chosen.ranges, [field]: range } })
      }
    />
  );
}
