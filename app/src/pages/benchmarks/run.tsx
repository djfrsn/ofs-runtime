/**
 * What one benchmark run found, as the design's board has it: the recommendation and the facts of
 * the run, each configuration by what a trial cost and how often it was right, and each task under
 * each configuration. What the runtime does not work out (a recommendation, an overall score, a
 * summary) is drawn where the board has it, off.
 */
import type { ReactNode } from "react";
import { Card, Section } from "../../kit/card.tsx";
import { Empty, ErrorNotice } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { moneyText, timeText } from "../../kit/format.ts";
import { Heatmap } from "../../kit/heatmap.tsx";
import { Icon } from "../../kit/icon.tsx";
import { KeyValue } from "../../kit/key-value.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { Scatter } from "../../kit/scatter.tsx";
import { Stat } from "../../kit/stat.tsx";
import type { Column, TableRow } from "../../kit/table-order.ts";
import { Table } from "../../kit/table.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { Figure } from "../measure/parts.tsx";
import { placeOf, useNarrow } from "../measure/search.ts";
import {
  countsOf,
  durationWords,
  heatRows,
  judgeShare,
  trialsOf,
} from "./figures.ts";
import type { BenchmarksData, ConfigurationData, RunData } from "./reads.ts";

const number = (value: number | null, unit?: string) =>
  unit === undefined
    ? ({ type: "number", value } as const)
    : ({ type: "number", value, unit } as const);

const text = (words: string) => ({ type: "text", text: words }) as const;

/** Two decimals of a share or of dollars; null stays null. */
const hundredths = (value: number | null) =>
  value === null ? null : Math.round(value * 100) / 100;

/** Hands the reader a file made in the page: no request is sent for it. */
export function download(name: string, content: string): void {
  const file = new Blob([content], { type: "text/csv;charset=utf-8" });
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  URL.revokeObjectURL(address);
}

/** What a trial of the configuration cost, over the trials that reported a cost. */
const averageCost = ({ costUsd, costReported }: ConfigurationData) =>
  costUsd === null || costReported === 0 ? null : costUsd / costReported;

/** A cost that nobody reported is said so, never shown as zero. */
function costWords(run: RunData): string | undefined {
  const { costUsd, costReported, ran } = countsOf(run);
  if (costUsd === null) return undefined;
  const by =
    costReported === ran ? "" : ` · reported by ${costReported} of ${ran}`;
  return `≥ ${moneyText(costUsd)}${by}`;
}

function completedWords(run: RunData): string | undefined {
  if (run.endedAt === undefined) return undefined;
  const took = durationWords(run.startedAt, run.endedAt);
  return `${timeText(run.endedAt)}${took === undefined ? "" : ` · ${took}`}`;
}

const NOT_BUILT = "Not built yet";

function Facts9({ run }: { readonly run: RunData }) {
  const narrow = useNarrow();
  const { trials, ran } = countsOf(run);
  const started =
    run.startedAt === undefined ? undefined : timeText(run.startedAt);
  return (
    <Grid columns={narrow ? 1 : 3}>
      <Item>
        <Figure label="Target evaluated" value={run.target} />
      </Item>
      <Item>
        <Figure label="Started by" value={undefined} why={NOT_BUILT} />
      </Item>
      <Item>
        <Figure label="Started" value={started} />
      </Item>
      <Item>
        <Figure label="Completed" value={completedWords(run)} />
      </Item>
      <Item>
        <Figure label="Factory commit" value={undefined} why={NOT_BUILT} />
      </Item>
      <Item>
        <Figure
          label="Completed trials"
          value={`${ran} / ${trials}${ran === trials ? "" : ` · ${trials - ran} did not run`}`}
        />
      </Item>
      <Item>
        <Figure
          label="Total cost"
          value={costWords(run)}
          why="No trial reported a cost"
        />
      </Item>
      <Item>
        <Figure label="Suite" value={run.suite.name} />
      </Item>
      <Item>
        <Figure label="Trials per task" value={String(run.trialsPerTask)} />
      </Item>
    </Grid>
  );
}

const Hero = ({ run }: { readonly run: RunData }) => (
  <Card>
    <Grid columns={4}>
      <Item span={3}>
        <Stack>
          <Stat
            label="Overall recommendation"
            value={null}
            notBuilt
            note="No configuration is recommended yet: the numbers below are what was measured"
          />
          <Facts9 run={run} />
        </Stack>
      </Item>
      <Item>
        <Stat
          label="Overall"
          value={null}
          notBuilt
          note="No overall score is worked out"
        />
      </Item>
    </Grid>
  </Card>
);

const Words = () => {
  const narrow = useNarrow();
  return (
    <Grid columns={narrow ? 1 : 3}>
      <Item span={narrow ? 1 : 2}>
        <Section title="Summary" look="list">
          <Hint
            text={NOT_BUILT}
            detail="No summary of a run is written. Its report is the numbers on this page."
          />
        </Section>
      </Item>
      <Item>
        <Section title="Additional recommendations" look="list">
          <KeyValue
            pairs={[
              { label: "Most efficient", value: number(null) },
              { label: "Lowest cost option", value: number(null) },
            ]}
          />
        </Section>
      </Item>
    </Grid>
  );
};

const CONFIGURATIONS: readonly Column[] = [
  { id: "name", label: "Configuration", type: "text" },
  { id: "correct", label: "Correctness", type: "number", size: "small" },
  { id: "judge", label: "Judge", type: "number", size: "small" },
  { id: "overall", label: "Overall", type: "number", size: "small" },
  { id: "cost", label: "Avg cost", type: "number", size: "small" },
];

const configurationRow = (run: RunData, one: ConfigurationData): TableRow => ({
  id: one.name,
  cells: {
    name: text(
      one.notRunReason === undefined
        ? one.name
        : `${one.name} (did not run: ${one.notRunReason})`,
    ),
    correct: number(hundredths(one.codePassRate)),
    judge: number(hundredths(judgeShare(trialsOf(run, one.name)))),
    // No overall score is worked out of the two.
    overall: number(null),
    cost: number(hundredths(averageCost(one)), "USD"),
  },
});

/** A configuration with both a cost and a share of trials its checks passed. */
const pointsOf = (run: RunData) =>
  run.configurations.flatMap((one) => {
    const cost = averageCost(one);
    return cost === null || one.codePassRate === null
      ? []
      : [{ label: one.name, x: cost, y: hundredths(one.codePassRate) ?? 0 }];
  });

const omittedWords = ({ chart }: RunData) =>
  chart.omitted.length === 0
    ? ""
    : `Not drawn: ${chart.omitted
        .map(({ configuration, reason }) => `${configuration} (${reason})`)
        .join("; ")}.`;

function Compared({ run }: { readonly run: RunData }) {
  const narrow = useNarrow();
  return (
    <Grid columns={narrow ? 1 : 5}>
      <Item span={narrow ? 1 : 2}>
        <Card>
          <Scatter
            title="Task correctness vs average cost"
            named="Configuration"
            x={{ label: "Average cost per trial", unit: "USD" }}
            y={{ label: "Task correctness", most: 1 }}
            points={pointsOf(run)}
            empty="No configuration has both a cost and a trial its checks decided"
          />
          <Text look="note" text={omittedWords(run)} />
        </Card>
      </Item>
      <Item span={narrow ? 1 : 3}>
        <Section title="Configurations" look="list">
          <Table
            label="Configurations"
            columns={CONFIGURATIONS}
            rows={run.configurations.map((one) => configurationRow(run, one))}
            firstSort={{ column: "correct", direction: "descending" }}
            empty="The report names no configuration"
          />
        </Section>
      </Item>
    </Grid>
  );
}

function ByScorer({ run }: { readonly run: RunData }) {
  const narrow = useNarrow();
  const columns = run.configurations.map(({ name }) => name);
  const trials =
    run.trialsPerTask === 1 ? "1 trial" : `${run.trialsPerTask} trials`;
  return (
    <Section
      title="By scorer"
      look="group"
      beside={
        <Facts look="note">Mean of {trials} per task and configuration</Facts>
      }
    >
      <Grid columns={narrow ? 1 : 3}>
        <Item>
          <Card>
            <Heatmap
              title="Task correctness"
              axis="Task"
              as="decimal"
              columns={columns}
              rows={heatRows(run)}
              empty="This run has no task or no configuration"
            />
            <Text
              look="note"
              text="The share of trials the task's own checks passed. A dash: no check decided one."
            />
          </Card>
        </Item>
        <Item>
          <Card>
            <Heatmap
              title="Judge"
              axis="Task"
              as="decimal"
              columns={columns}
              rows={heatRows(run, judgeShare)}
              empty="This run has no task or no configuration"
            />
            <Text
              look="note"
              text={`The share of trials the judge${run.judgeModel === undefined ? "" : ` (${run.judgeModel})`} passed. Its verdicts are unvalidated. A dash: it gave none.`}
            />
          </Card>
        </Item>
      </Grid>
    </Section>
  );
}

const Back = (props: {
  readonly factory: string;
  readonly run: RunData | undefined;
}): ReactNode => (
  <Row gap="small">
    <Icon name="previous" size="small" />
    <Link
      text={props.run?.suite.name ?? "Benchmarks"}
      to={placeOf(
        props.factory,
        "benchmarks",
        props.run === undefined ? {} : { suite: props.run.suite.slug },
      )}
      small
    />
  </Row>
);

const Result = ({ run }: { readonly run: RunData }) => (
  <>
    <Section
      title={run.runId}
      look="group"
      under={
        <Row gap="small">
          <StatusPill
            state="ok"
            word="Succeeded"
            detail="The run wrote its report"
          />
          <Facts look="small">
            <Fact value={String(run.tasks.length)} unit="tasks" />
            <Fact
              value={String(run.configurations.length)}
              unit="configurations"
            />
            <Fact value={String(run.trialsPerTask)} unit="trials each" />
          </Facts>
        </Row>
      }
    >
      <Stack>
        <Hero run={run} />
        <Words />
        <Compared run={run} />
      </Stack>
    </Section>
    <ByScorer run={run} />
  </>
);

export function RunResult(props: {
  readonly factory: string;
  readonly asked: string;
  readonly data: BenchmarksData;
}) {
  const { factory, asked, data } = props;
  const { run, runProblem } = data;
  return (
    <Stack>
      <Back factory={factory} run={run} />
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
