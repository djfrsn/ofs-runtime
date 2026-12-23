/**
 * What one benchmark run found: its facts, each configuration by what it cost and how often it
 * passed, each task under each configuration, and every trial. The trials can be taken away as a
 * CSV file, made here from what is shown.
 */
import type { ReactNode } from "react";
import { Button } from "../../kit/button.tsx";
import { Card, Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Empty, ErrorNotice } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { moneyText, numberText } from "../../kit/format.ts";
import { Heatmap } from "../../kit/heatmap.tsx";
import { Icon } from "../../kit/icon.tsx";
import { KeyValue, type Pair } from "../../kit/key-value.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { Badge, CountPill } from "../../kit/pill.tsx";
import { Scatter } from "../../kit/scatter.tsx";
import type { Tone } from "../../kit/state-word.tsx";
import type { Column, TableRow } from "../../kit/table-order.ts";
import { Table } from "../../kit/table.tsx";
import { Text } from "../../kit/text.tsx";
import {
  countsOf,
  heatRows,
  percentOf,
  secondsOf,
  trialsCsv,
} from "./figures.ts";
import type {
  BenchmarksData,
  ConfigurationData,
  RunData,
  TrialData,
} from "./reads.ts";
import { placeOf, useNarrow } from "./search.ts";

const number = (value: number | null, unit?: string) =>
  unit === undefined
    ? ({ type: "number", value } as const)
    : ({ type: "number", value, unit } as const);

const text = (words: string) => ({ type: "text", text: words }) as const;

/** Hands the reader a file made in the page: no request is sent for it. */
function download(name: string, content: string): void {
  const file = new Blob([content], { type: "text/csv;charset=utf-8" });
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  URL.revokeObjectURL(address);
}

/** A cost that nobody reported is said so, never shown as zero. */
function costWords(
  costUsd: number | null,
  reported: number,
  of: number,
): string {
  if (costUsd === null) return "not reported";
  const all =
    reported === of ? "" : `, reported by ${reported} of ${of} trials`;
  return `${moneyText(costUsd)}${all}`;
}

function judgeWords({ judge, judgeModel }: RunData): string {
  if (judge.verdicts === 0) return "did not run";
  const cost =
    judge.costUsd === null
      ? "cost not reported"
      : `${moneyText(judge.costUsd)}, kept apart`;
  const verdicts = numberText(
    judge.verdicts,
    judge.verdicts === 1 ? "verdict" : "verdicts",
  );
  return `${judgeModel ?? "model not recorded"} · ${verdicts}, unvalidated · ${cost}`;
}

function factsOf(run: RunData): Pair[] {
  const counted = countsOf(run);
  return [
    { label: "Suite", value: text(run.suite.name) },
    { label: "Target evaluated", value: text(run.target) },
    { label: "Started", value: { type: "time", at: run.startedAt ?? null } },
    { label: "Completed", value: { type: "time", at: run.endedAt ?? null } },
    {
      label: "Trials that ran",
      value: text(`${counted.ran} of ${counted.trials}`),
    },
    {
      label: "Total cost",
      value: text(
        costWords(counted.costUsd, counted.costReported, counted.ran),
      ),
    },
    { label: "Judge", value: text(judgeWords(run)) },
  ];
}

const CONFIGURATIONS: readonly Column[] = [
  { id: "name", label: "Config", type: "text" },
  { id: "rate", label: "Pass rate", type: "number", size: "small" },
  { id: "pass", label: "Passed", type: "number", size: "small" },
  { id: "fail", label: "Failed", type: "number", size: "small" },
  { id: "ran", label: "Ran", type: "number", size: "small" },
  { id: "cost", label: "Cost", type: "number", size: "small" },
  { id: "time", label: "Mean time", type: "number", size: "small" },
  { id: "overrides", label: "What it overrides", type: "text" },
];

const configurationRow = (one: ConfigurationData): TableRow => ({
  id: one.name,
  cells: {
    name: text(one.name),
    rate: number(
      one.codePassRate === null ? null : percentOf(one.codePassRate),
      "%",
    ),
    pass: number(one.pass),
    fail: number(one.fail),
    ran: number(one.ran),
    cost: number(one.costUsd, "USD"),
    time: number(secondsOf(one.meanDurationMs), "s"),
    overrides: text(
      one.notRunReason === undefined
        ? one.overrides
        : `${one.overrides}. Did not run: ${one.notRunReason}`,
    ),
  },
});

/**
 * The judge's verdict stands with the reason: a column of its own makes the table wider than the
 * page at the width the design is drawn at.
 */
const TRIALS: readonly Column[] = [
  { id: "configuration", label: "Config", type: "text", size: "small" },
  { id: "task", label: "Task", type: "text", size: "medium" },
  { id: "trial", label: "Trial", type: "number", size: "small" },
  { id: "outcome", label: "Outcome", type: "status", size: "small" },
  { id: "notes", label: "Why, and the judge", type: "text" },
  { id: "time", label: "Time", type: "number", size: "small" },
  { id: "cost", label: "Cost", type: "number", size: "small" },
];

/** The outcomes the runtime writes; another is shown with its own word and no tone. */
const OUTCOMES: Readonly<Record<string, { tone: Tone; word: string }>> = {
  pass: { tone: "good", word: "Passed" },
  fail: { tone: "bad", word: "Failed" },
  "judge-only": { tone: "neutral", word: "Judge only" },
  error: { tone: "bad", word: "Error" },
  needs_human: { tone: "warning", word: "Waiting" },
  "not-run": { tone: "neutral", word: "Not run" },
};

const notesOf = ({ reason, judge }: TrialData) =>
  [reason, judge === undefined ? undefined : `Judge: ${judge}`]
    .filter((part) => part !== undefined && part !== "")
    .join(". ");

const trialRows = (run: RunData): TableRow[] =>
  run.cells.flatMap(({ configuration, task, trials }) =>
    trials.map((trial) => ({
      id: `${configuration} ${task} ${trial.trial}`,
      cells: {
        configuration: text(configuration),
        task: text(task),
        trial: number(trial.trial),
        outcome: {
          type: "status",
          ...(OUTCOMES[trial.outcome] ?? {
            tone: "neutral",
            word: trial.outcome,
          }),
        },
        notes: text(notesOf(trial)),
        time: number(secondsOf(trial.durationMs), "s"),
        cost: number(trial.costUsd, "USD"),
      },
    })),
  );

const Back = (props: {
  readonly factory: string;
  readonly run: string;
}): ReactNode => (
  <Row gap="small">
    <Icon name="previous" size="small" />
    <Link text="All runs" to={placeOf(props.factory, "benchmarks")} small />
    <Facts look="mono">
      <Fact label={props.run} />
    </Facts>
  </Row>
);

const Head = ({ run }: { readonly run: RunData }) => (
  <Section
    title={run.runId}
    look="thing"
    beside={<Badge text={run.suite.slug} mono />}
    action={
      <Row gap="small">
        <Button
          size="small"
          onClick={() => download(`${run.runId}.csv`, trialsCsv(run))}
        >
          Export CSV
        </Button>
        <Popover
          title="Run the suite again"
          trigger={<Button size="small">Run again</Button>}
        >
          <Text text="In your terminal. The new run appears in the list when it has ended." />
          <Command command={`ofs bench ${run.suite.slug}`} />
        </Popover>
      </Row>
    }
  >
    <KeyValue pairs={factsOf(run)} />
  </Section>
);

const omittedWords = ({ chart }: RunData) =>
  chart.omitted.length === 0
    ? ""
    : `Not drawn: ${chart.omitted
        .map(({ configuration, reason }) => `${configuration} (${reason})`)
        .join("; ")}.`;

function Compared({ run }: { readonly run: RunData }) {
  const narrow = useNarrow();
  return (
    <Grid columns={narrow ? 1 : 2}>
      <Item>
        <Card>
          <Scatter
            title="Pass rate against cost"
            named="Configuration"
            x={{ label: "Cost", unit: "USD" }}
            y={{ label: "Pass rate", unit: "%", most: 100 }}
            points={run.chart.points.map((point) => ({
              label: point.configuration,
              x: point.costUsd,
              y: percentOf(point.passRate),
            }))}
            empty="No configuration has both a cost and a pass rate"
          />
          <Text look="note" text={omittedWords(run)} />
        </Card>
      </Item>
      <Item>
        <Card>
          <Heatmap
            title="Trials passed, by task"
            axis="Task"
            columns={run.configurations.map(({ name }) => name)}
            rows={heatRows(run)}
            empty="This run has no task or no configuration"
          />
          <Text
            look="note"
            text="Of the trials a check decided. A dash: none was."
          />
        </Card>
      </Item>
    </Grid>
  );
}

function Result({ run }: { readonly run: RunData }) {
  const trials = trialRows(run);
  return (
    <>
      <Head run={run} />
      <Compared run={run} />
      <Section
        title="Configurations"
        look="list"
        beside={
          <CountPill count={run.configurations.length} label="configurations" />
        }
      >
        <Table
          label="Configurations"
          columns={CONFIGURATIONS}
          rows={run.configurations.map(configurationRow)}
          firstSort={{ column: "rate", direction: "descending" }}
          empty="The report names no configuration"
        />
      </Section>
      <Section
        title="Trials"
        look="list"
        beside={<CountPill count={trials.length} label="trials" />}
        action={
          <Facts look="note">
            {run.trialsPerTask} for each task and configuration
          </Facts>
        }
      >
        <Table
          label="Trials"
          columns={TRIALS}
          rows={trials}
          pageSize={10}
          empty="The report holds no trial"
        />
      </Section>
    </>
  );
}

export function RunResult(props: {
  readonly factory: string;
  readonly asked: string;
  readonly data: BenchmarksData;
}) {
  const { factory, asked, data } = props;
  const { run, runProblem } = data;
  return (
    <Stack>
      <Back factory={factory} run={asked} />
      {run !== undefined && <Result run={run} />}
      {run === undefined && runProblem !== undefined && (
        <ErrorNotice
          what={`Run ${asked} cannot be shown: ${runProblem}`}
          next="The other runs are in the list. A report that cannot be read stays on disk as it is."
        />
      )}
      {run === undefined && runProblem === undefined && (
        <Empty what="This run is not shown." next="Open it from the list." />
      )}
    </Stack>
  );
}
