/**
 * The numbers of one set of tasks — the whole range, or one worker, model or adapter of a split —
 * in the sections of the current page: what finished, its cost, the human interventions, the
 * share completed with no intervention, the time to completion, and rework.
 */
import type { ReactNode } from "react";
import type {
  NumbersGroupView,
  NumbersResponse,
  SplitKindView,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { StatGrid, StatTile } from "../../kit/stat-tile.tsx";
import { type Column, Table } from "../../kit/table.tsx";
import { SectionTitle, Verbatim } from "../../kit/text.tsx";
import { StackChart } from "./charts.tsx";
import { tasksHref } from "./controls.ts";
import { NamedNumbers } from "./named-numbers.tsx";
import {
  type Definitions,
  cleanSpecs,
  costSpecs,
  definitionOf,
  finishedSpecs,
  interventionSpecs,
  type NumberSpec,
  reworkSpecs,
  timeSpecs,
} from "./number-specs.ts";
import { countText } from "./numbers-format.ts";

function Section(props: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={props.id} data-slot="numbers-section">
      <SectionTitle id={props.id} level={3}>
        {props.title}
      </SectionTitle>
      {props.children}
    </section>
  );
}

/**
 * One number: its label, its value (a link to the tasks it counted), a note, its sample, why it
 * could not be computed when it could not, and the one line of its definition the server sent.
 */
function NumberTile(props: { readonly spec: NumberSpec }) {
  const { spec } = props;
  const link =
    spec.measure.tasks.length > 0
      ? {
          href: tasksHref(spec.measure.tasks),
          linkLabel: `${spec.label}: ${spec.value}. Show the tasks behind it.`,
        }
      : {};
  return (
    <StatTile
      slot="number"
      data-number={spec.id}
      labelFirst
      link="value"
      {...link}
      label={spec.label}
      value={spec.value}
      missing={spec.measure.value === null}
      why={spec.why}
      note={spec.note}
      sample={spec.sample}
      definition={spec.definition}
    />
  );
}

function Grid(props: {
  readonly label: string;
  readonly specs: readonly NumberSpec[];
}) {
  return (
    <StatGrid label={props.label} columns="fit" slot="number-grid">
      {props.specs.map((spec) => (
        <NumberTile key={spec.id} spec={spec} />
      ))}
    </StatGrid>
  );
}

function SubTitle(props: { readonly children: string }) {
  return (
    <SectionTitle level={4} slot="numbers-subtitle">
      {props.children}
    </SectionTitle>
  );
}

function Definition(props: { readonly id?: string; readonly text: string }) {
  return (
    <p
      data-number={props.id}
      data-slot="numbers-definition"
      className="m-0 mt-xs mb-xs max-w-190 text-sm text-muted"
    >
      {props.text}
    </p>
  );
}

function Rework(props: {
  readonly prefix: string;
  readonly group: NumbersGroupView;
  readonly definitions: Definitions;
}) {
  const { group, definitions } = props;
  return (
    <Section id={`${props.prefix}-rework`} title="Rework">
      {/* The one definition of rework, the same the task list states under its Rework column. */}
      <Definition
        id="reworkMeaning"
        text={definitionOf(definitions, "rework")}
      />
      <Grid label="Rework" specs={reworkSpecs(group, definitions)} />
      <SubTitle>Stage visits above one</SubTitle>
      <NamedNumbers
        id="reworkStages"
        rows={group.rework.stages}
        caption="Stage visits above one, by stage"
        nameHead="Stage"
        emptyText="No stage was entered twice in this range."
      />
      <Definition text={definitionOf(definitions, "reworkStages")} />
      <SubTitle>Failed checks</SubTitle>
      <NamedNumbers
        id="failedChecks"
        rows={group.rework.failedChecks}
        caption="Failed checks by name"
        nameHead="Check"
        emptyText="No check failed in this range."
      />
      <Definition text={definitionOf(definitions, "failedChecks")} />
    </Section>
  );
}

interface SectionOf {
  readonly id: string;
  readonly title: string;
  readonly specs: (group: NumbersGroupView, d: Definitions) => NumberSpec[];
}

const SECTIONS: readonly SectionOf[] = [
  { id: "finished", title: "Tasks that finished", specs: finishedSpecs },
  { id: "cost", title: "Cost of the completed tasks", specs: costSpecs },
  {
    id: "interventions",
    title: "Human interventions",
    specs: interventionSpecs,
  },
  {
    id: "clean",
    title: "Completed with no intervention but a required gate answer",
    specs: cleanSpecs,
  },
  { id: "time", title: "Time to completion", specs: timeSpecs },
];

/** Numbers 4 to 9 of one group. `prefix` keeps the ids of two groups apart. */
export function GroupBlock(props: {
  readonly prefix: string;
  readonly group: NumbersGroupView;
  readonly definitions: Definitions;
}) {
  const { prefix, group, definitions } = props;
  return (
    <div data-slot="numbers-block">
      {SECTIONS.map(({ id, title, specs }) => (
        <Section key={id} id={`${prefix}-${id}`} title={title}>
          <Grid label={title} specs={specs(group, definitions)} />
        </Section>
      ))}
      <Rework prefix={prefix} group={group} definitions={definitions} />
    </div>
  );
}

const SPLIT_WORD = {
  none: "Group",
  worker: "Worker",
  model: "Model",
  adapter: "Adapter",
} satisfies { readonly [S in SplitKindView]: string };

function splitWord(split: SplitKindView): string {
  return SPLIT_WORD[split];
}

/** The heading of one group of a split: "Adapter: codex — 2 tasks", the key as it is. */
export function GroupTitle(props: {
  readonly group: NumbersGroupView;
  readonly split: SplitKindView;
}) {
  const { group, split } = props;
  return (
    <span>
      {splitWord(split)}: <Verbatim>{group.key}</Verbatim> —{" "}
      {plural(group.tasks, "task")}
    </span>
  );
}

type Outcome = "completed" | "failed" | "cancelled";

const OUTCOMES: readonly { readonly name: Outcome }[] = [
  { name: "completed" },
  { name: "failed" },
  { name: "cancelled" },
];

function CountLink(props: {
  readonly group: NumbersGroupView;
  readonly outcome: Outcome;
}) {
  const measure = props.group[props.outcome];
  const value = countText(measure);
  if (measure.tasks.length === 0) return value;
  return (
    <a
      href={tasksHref(measure.tasks)}
      aria-label={`${props.group.key} ${props.outcome}: ${value}. Show the tasks behind it.`}
      className="focus-ring"
    >
      {value}
    </a>
  );
}

function splitColumns(
  word: string,
  definitions: Definitions,
): readonly Column<NumbersGroupView>[] {
  return [
    {
      key: "group",
      header: word,
      cell: (group) => (
        <span className="font-mono">
          <Verbatim>{group.key}</Verbatim>
        </span>
      ),
    },
    {
      key: "tasks",
      header: "Tasks",
      numeric: true,
      cell: (group) => String(group.tasks),
    },
    ...OUTCOMES.map(
      ({ name }): Column<NumbersGroupView> => ({
        key: name,
        header: name.charAt(0).toUpperCase() + name.slice(1),
        hint: definitionOf(definitions, name),
        numeric: true,
        cell: (group) => <CountLink group={group} outcome={name} />,
      }),
    ),
  ];
}

/** Under a split: what finished in each group, by how it finished, as a chart and its table. */
export function SplitOutcomes(props: { readonly data: NumbersResponse }) {
  const { data } = props;
  const word = splitWord(data.split);
  const caption = `Tasks that finished, by ${word.toLowerCase()} and by how they finished`;
  const columns = splitColumns(word, data.definitions);
  return (
    <section aria-labelledby="numbers-split-title" data-slot="numbers-section">
      <SectionTitle id="numbers-split-title" level={3}>
        By {word.toLowerCase()}
      </SectionTitle>
      <div className="max-w-190">
        <StackChart
          title={caption}
          series={OUTCOMES}
          data={data.groups.map((group) => ({
            key: group.key,
            label: group.key,
            total: group.tasks,
            parts: [
              group.completed.value,
              group.failed.value,
              group.cancelled.value,
            ],
          }))}
        />
        <Table
          caption={caption}
          columns={columns}
          rows={data.groups}
          rowKey={(group) => group.key}
          empty="No group in this range."
        />
      </div>
    </section>
  );
}
