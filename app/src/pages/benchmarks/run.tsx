/**
 * What one benchmark run found. A run whose report has a verdict is drawn by `verdict.tsx`. One of a
 * version that worked out none opens as it did: the facts of the run, each configuration by what a
 * trial cost and how often it was right, and each task under each configuration, with a dash where
 * the verdict would be.
 */
import { Button } from "../../kit/button.tsx";
import { Card } from "../../kit/card.tsx";
import { Empty, ErrorNotice } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { HeatLegend, Heatmap } from "../../kit/heatmap.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Group, Panel, PanelLines, Panels } from "../../kit/panel.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import {
  RowFact,
  RowFacts,
  Rows,
  type RowsColumn,
  type RowsRow,
} from "../../kit/rows.tsx";
import { RunCard, type RunFact } from "../../kit/run-card.tsx";
import { Scatter } from "../../kit/scatter.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { ThingHead, ThingSteps } from "../../kit/thing-head.tsx";
import { placeOf, useNarrow } from "../../shell/places.ts";
import {
  atLeastWords,
  dateWords,
  moneyWords,
  scoreWords,
} from "../../kit/board-words.ts";
import { RunPopover } from "./run-popover.tsx";
import {
  countsOf,
  durationWords,
  heatRows,
  gradedOf,
  timedOutOf,
  trialsCsv,
  trialsOf,
} from "./figures.ts";
import type {
  BenchmarksData,
  ConfigurationData,
  RunData,
  RunRowData,
  SuiteData,
} from "./reads.ts";
import { markOf, seriesOf } from "./marks.tsx";
import { goesOn, standingOf } from "./run-state.ts";
import { VerdictResult } from "./verdict.tsx";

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

/** What a trial of the configuration cost, over the trials that reported a cost. */
const averageCost = ({ costUsd, costReported }: ConfigurationData) =>
  costUsd === null || costReported === 0 ? null : costUsd / costReported;

/** A cost that nobody reported is said so, never shown as zero. */
function costWords(run: RunData): string | undefined {
  const { costUsd, costReported, ran } = countsOf(run);
  if (costUsd === null) return undefined;
  const by =
    costReported === ran ? "" : ` · reported by ${costReported} of ${ran}`;
  return `${atLeastWords(costUsd)}${by}`;
}

function completedWords(run: RunData): string | undefined {
  if (run.endedAt === undefined) return undefined;
  const took = durationWords(run.startedAt, run.endedAt);
  return `${dateWords(run.endedAt)}${took === undefined ? "" : ` · ${took}`}`;
}

/** `31 / 36 · 5 timed out`, and how many did not run at all. */
function trialsWords(run: RunData): string {
  const { trials, ran } = countsOf(run);
  const timedOut = timedOutOf(run.cells.flatMap((cell) => cell.trials));
  return [
    `${ran} / ${trials}`,
    timedOut === 0 ? "" : `${timedOut} timed out`,
    ran === trials ? "" : `${trials - ran} did not run`,
  ]
    .filter((words) => words !== "")
    .join(" · ");
}

const NO_VERDICT =
  "The report is of a version that did not work out which configuration is best";

/** The nine facts of a run, three abreast, in the order of the board. */
const factsOf = (run: RunData): RunFact[] => [
  { label: "Target evaluated", value: run.target, mono: true },
  { label: "Started by", value: run.startedBy },
  {
    label: "Started",
    value: run.startedAt === undefined ? undefined : dateWords(run.startedAt),
  },
  { label: "Completed", value: completedWords(run) },
  { label: "Factory commit", value: run.commit?.slice(0, 7), mono: true },
  { label: "Completed trials", value: trialsWords(run) },
  {
    label: "Total cost",
    value: costWords(run),
    why: "No trial reported a cost",
  },
  { label: "Suite", value: run.suite.name },
  { label: "Trials per task", value: String(run.trialsPerTask) },
];

const Words = () => (
  <Panels split="lead" narrow={useNarrow()}>
    <Panel title="Summary" look="snug">
      <Hint
        text="No summary"
        detail={`${NO_VERDICT}. Its numbers are on this page.`}
      />
    </Panel>
    <Panel title="Additional recommendations" look="snug">
      <PanelLines
        lines={[
          {
            label: "Most efficient",
            name: undefined,
            value: undefined,
            why: NO_VERDICT,
          },
          {
            label: "Lowest cost option",
            name: undefined,
            value: undefined,
            why: NO_VERDICT,
          },
        ]}
      />
    </Panel>
  </Panels>
);

const countWords = (count: number, one: string) =>
  `${count} ${count === 1 ? one : `${one}s`}`;

const CONFIGURATIONS: readonly RowsColumn[] = [
  { id: "name", label: "Configuration" },
  { id: "correct", label: "Correctness", share: 19.5, end: true, sorted: true },
  { id: "judge", label: "Judge", share: 12, end: true },
  { id: "overall", label: "Overall", share: 14.63, end: true },
  { id: "cost", label: "Avg cost", share: 12.95, end: true },
];

const score = (value: number | null, why: string) =>
  value === null ? { text: undefined, why } : { text: scoreWords(value) };

function configurationRow(
  run: RunData,
  one: ConfigurationData,
  suite: SuiteData | undefined,
): RowsRow {
  const trials = trialsOf(run, one.name);
  const cost = averageCost(one);
  const graded = gradedOf(trials);
  return {
    id: one.name,
    cells: {
      name: {
        text: one.name,
        before: markOf(one, suite),
        mono: true,
        strong: true,
        series: seriesOf(run, one.name),
      },
      correct: score(one.codePassRate, "No check decided a trial"),
      judge:
        graded === 0
          ? { text: undefined, why: "The judge graded no trial" }
          : { text: `${graded} graded` },
      // No overall score is worked out.
      overall: { text: undefined, why: NO_VERDICT },
      cost:
        cost === null
          ? { text: undefined, why: "No trial reported a cost" }
          : { text: moneyWords(cost) },
    },
    more: (
      <RowFacts>
        <RowFact label="Trials" value={`${one.ran} / ${one.trials}`} />
        <RowFact label="Timed out" value={String(timedOutOf(trials))} />
        <RowFact
          label="Overrides"
          value={one.overrides === "" ? undefined : one.overrides}
          mono
          why="None: the factory as it is"
        />
        {one.notRunReason !== undefined && (
          <RowFact label="Did not run:" value={one.notRunReason} />
        )}
      </RowFacts>
    ),
  };
}

/** A configuration with both a cost and a share of trials its checks passed. */
const pointsOf = (run: RunData) =>
  run.configurations.flatMap((one) => {
    const cost = averageCost(one);
    return cost === null || one.codePassRate === null
      ? []
      : [
          {
            label: one.name,
            x: cost,
            y: one.codePassRate,
            series: seriesOf(run, one.name),
          },
        ];
  });

const omittedWords = ({ chart }: RunData) =>
  chart.omitted.length === 0
    ? ""
    : `Not drawn: ${chart.omitted
        .map(({ configuration, reason }) => `${configuration} (${reason})`)
        .join("; ")}.`;

interface RunProps {
  readonly run: RunData;
  /** The suite as the factory's files have it now, when they have it. */
  readonly suite: SuiteData | undefined;
}

function Compared({ run, suite }: RunProps) {
  const narrow = useNarrow();
  const ordered = run.configurations.toSorted(
    (a, b) => (b.codePassRate ?? -1) - (a.codePassRate ?? -1),
  );
  return (
    <Panels split="even" narrow={narrow}>
      <Panel title="Task correctness vs average cost" look="snug">
        <Scatter
          title="Task correctness vs average cost"
          named="Configuration"
          x={{
            label: "Average cost per trial (local estimate)",
            write: moneyWords,
          }}
          y={{ label: "Task correctness", write: scoreWords }}
          top={1}
          points={pointsOf(run)}
          empty="No configuration has both a cost and a trial its checks decided"
        />
        {run.chart.omitted.length > 0 && (
          <Text look="note" text={omittedWords(run)} />
        )}
      </Panel>
      <Panel title="Configurations" look="snug" flush>
        <Rows
          label="Configurations"
          columns={CONFIGURATIONS}
          rows={ordered.map((one) => configurationRow(run, one, suite))}
          firstOpen={ordered.slice(0, 1).map((one) => one.name)}
          empty="The report names no configuration"
        />
      </Panel>
    </Panels>
  );
}

function ByScorer({ run }: { readonly run: RunData }) {
  const narrow = useNarrow();
  const columns = run.configurations.map(({ name }) => name);
  const trials =
    run.trialsPerTask === 1 ? "1 trial" : `${run.trialsPerTask} trials`;
  const timedOut = timedOutOf(run.cells.flatMap((cell) => cell.trials)) > 0;
  return (
    <Group
      title="By scorer"
      note={`Mean of ${trials} per task and configuration`}
    >
      <Stack>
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
            </Card>
          </Item>
        </Grid>
        <HeatLegend
          {...(timedOut && {
            note: "At least one trial had a check that ran into its time limit.",
          })}
        />
        <Text
          look="note"
          text={`Task correctness is the share of trials the task's own checks passed. A dash: nothing decided the trials. The judge${run.judgeModel === undefined ? "" : ` (${run.judgeModel})`} graded ${countWords(run.judge.verdicts, "trial")}; it is not validated, so its grades are not shown.`}
        />
      </Stack>
    </Group>
  );
}

/** Beside the run's id: the file of its trials, and the way to run the suite again. */
const Actions = ({ run }: { readonly run: RunData | undefined }) => (
  <>
    <Button
      look="ghost"
      disabled={run === undefined}
      onClick={() =>
        run !== undefined && download(`${run.runId}.csv`, trialsCsv(run))
      }
    >
      <Icon name="outside" />
      Export CSV
    </Button>
    <RunPopover word="Re-run" suite={run?.suite.slug ?? "<suite>"} />
  </>
);

const Result = ({ run, suite }: RunProps) => (
  <>
    <Stack>
      <RunCard
        lead="Overall recommendation"
        name={undefined}
        why={`${NO_VERDICT}: the numbers below are what was measured`}
        facts={factsOf(run)}
        overall={{
          label: "Overall",
          value: undefined,
          note: "Not worked out in this report",
        }}
      />
      <Words />
      <Compared run={run} suite={suite} />
    </Stack>
    <ByScorer run={run} />
  </>
);

/** A run that has nothing to read: one that goes on or was cancelled is no error. */
function NoResult(props: {
  readonly asked: string;
  readonly row: RunRowData | undefined;
  readonly problem: string | undefined;
}) {
  const { asked, row, problem } = props;
  if (row !== undefined && goesOn(row))
    return (
      <Empty
        what={`This run is ${standingOf(row).text.toLowerCase()}: its result is written when it ends.`}
        next={`In a terminal, ofs bench show ${asked} says how far it is.`}
      />
    );
  if (row?.state === "cancelled")
    return (
      <Empty
        what="This run was cancelled and wrote no report."
        next="The other runs are in the list."
      />
    );
  if (problem === undefined)
    return (
      <Empty what="This run is not shown." next="Open it from the list." />
    );
  return (
    <ErrorNotice
      what={`Run ${asked} cannot be shown: ${problem}`}
      next="The other runs are in the list. A report that cannot be read stays on disk as it is."
    />
  );
}

/** The runs of the same suite before and after this one, by when they started. */
function Steps(props: {
  readonly factory: string;
  readonly suite: string;
  readonly asked: string;
  readonly runs: readonly RunRowData[];
}) {
  const { factory, suite, asked, runs } = props;
  // Newest first, as the list has them.
  const same = runs.filter((row) => row.suiteSlug === suite);
  const at = same.findIndex(({ runId }) => runId === asked);
  if (at === -1) return null;
  const step = (row: RunRowData | undefined, which: string) => ({
    label: row === undefined ? `No run ${which}` : `Run ${which}: ${row.runId}`,
    to: row && placeOf(factory, "benchmarks", suite, row.runId),
  });
  return (
    <ThingSteps
      before={step(same[at + 1], "before this one")}
      after={step(same[at - 1], "after this one")}
    />
  );
}

export function RunResult(props: {
  readonly factory: string;
  /** The suite the address names: where the way back leads. */
  readonly suite: string;
  readonly asked: string;
  readonly data: BenchmarksData;
}) {
  const { factory, suite, asked, data } = props;
  const { run, runProblem } = data;
  const row = data.runs.find(({ runId }) => runId === asked);
  const standing = standingOf(row ?? {});
  const declared = data.suites?.find(({ slug }) => slug === run?.suite.slug);
  return (
    <Stack gap="large">
      <ThingHead
        back={{
          text: run?.suite.name ?? suite,
          to: placeOf(factory, "benchmarks", run?.suite.slug ?? suite),
        }}
        title={run?.runId ?? asked}
        mono
        beside={
          <Steps
            factory={factory}
            suite={run?.suite.slug ?? suite}
            asked={asked}
            runs={data.runs}
          />
        }
        actionAt="top"
        action={<Actions run={run} />}
      >
        {run !== undefined && (
          <Row gap="small">
            <StatusPill
              state={standing.state}
              word={standing.text}
              detail={standing.why}
            />
            <Facts look="small">
              <Fact label={countWords(run.tasks.length, "task")} />
              <Fact
                label={countWords(run.configurations.length, "configuration")}
              />
              <Fact label={`${countWords(run.trialsPerTask, "trial")} each`} />
            </Facts>
          </Row>
        )}
      </ThingHead>
      {run === undefined ? (
        <NoResult asked={asked} row={row} problem={runProblem} />
      ) : run.verdict === undefined ? (
        <Result run={run} suite={declared} />
      ) : (
        <VerdictResult run={run} verdict={run.verdict} suite={declared} />
      )}
    </Stack>
  );
}
