/**
 * What one benchmark run found, as the design's board has it: the recommendation and the facts of
 * the run, each configuration by what a trial cost and how often it was right, and each task under
 * each configuration. What the runtime does not work out (a recommendation, an overall score, a
 * summary) is drawn where the board has it, off.
 */
import { Button } from "../../kit/button.tsx";
import { Card, Section } from "../../kit/card.tsx";
import { Empty, ErrorNotice } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { HeatLegend, Heatmap } from "../../kit/heatmap.tsx";
import { Icon } from "../../kit/icon.tsx";
import { KeyValue } from "../../kit/key-value.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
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
import { ThingHead } from "../../kit/thing-head.tsx";
import { Off } from "../measure/parts.tsx";
import { placeOf, useNarrow } from "../measure/search.ts";
import {
  atLeastWords,
  dateWords,
  moneyWords,
  scoreWords,
} from "../measure/words.ts";
import { RunPopover } from "./run-popover.tsx";
import {
  countsOf,
  durationWords,
  heatRows,
  judgeShare,
  timedOutOf,
  trialsCsv,
  trialsOf,
} from "./figures.ts";
import type { BenchmarksData, ConfigurationData, RunData } from "./reads.ts";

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

const NOT_BUILT = "Not built yet";

/** The nine facts of a run, three abreast, in the order of the board. */
const factsOf = (run: RunData): RunFact[] => [
  { label: "Target evaluated", value: run.target, mono: true },
  { label: "Started by", value: undefined, why: NOT_BUILT },
  {
    label: "Started",
    value: run.startedAt === undefined ? undefined : dateWords(run.startedAt),
  },
  { label: "Completed", value: completedWords(run) },
  { label: "Factory commit", value: undefined, why: NOT_BUILT },
  { label: "Completed trials", value: trialsWords(run) },
  {
    label: "Total cost",
    value: costWords(run),
    why: "No trial reported a cost",
  },
  { label: "Suite", value: run.suite.name },
  { label: "Trials per task", value: String(run.trialsPerTask) },
];

const Words = () => {
  const narrow = useNarrow();
  return (
    <Grid columns={narrow ? 1 : 8}>
      <Item span={narrow ? 1 : 5}>
        <Section title="Summary" look="list">
          <Hint
            text={NOT_BUILT}
            detail="No summary of a run is written. Its report is the numbers on this page."
          />
        </Section>
      </Item>
      <Item span={narrow ? 1 : 3}>
        <Section title="Additional recommendations" look="list">
          <KeyValue
            pairs={[
              {
                label: "Most efficient",
                value: { type: "number", value: null },
              },
              {
                label: "Lowest cost option",
                value: { type: "number", value: null },
              },
            ]}
          />
        </Section>
      </Item>
    </Grid>
  );
};

/** The colour of a configuration by its place in the run: as the board has the first three. */
const SERIES = [1, 3, 4, 2, 5, 6];

const seriesOf = (run: RunData, name: string) =>
  SERIES[run.configurations.findIndex((one) => one.name === name)] ?? 6;

const CONFIGURATIONS: readonly RowsColumn[] = [
  { id: "name", label: "Configuration" },
  { id: "correct", label: "Correctness", share: 16, end: true, sorted: true },
  { id: "judge", label: "Judge", share: 11, end: true },
  { id: "overall", label: "Overall", share: 12, end: true },
  { id: "cost", label: "Avg cost", share: 14, end: true },
];

const score = (value: number | null, why: string) =>
  value === null ? { text: undefined, why } : { text: scoreWords(value) };

function configurationRow(run: RunData, one: ConfigurationData): RowsRow {
  const trials = trialsOf(run, one.name);
  const cost = averageCost(one);
  return {
    id: one.name,
    cells: {
      name: {
        text: one.name,
        mono: true,
        strong: true,
        series: seriesOf(run, one.name),
      },
      correct: score(one.codePassRate, "No check decided a trial"),
      judge: score(judgeShare(trials), "The judge gave no verdict"),
      // No overall score is worked out of the two.
      overall: { text: undefined, why: NOT_BUILT },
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
        <Off
          text="Open trials"
          about="opens the tasks of this configuration's trials"
          look="ghost"
        />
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

function Compared({ run }: { readonly run: RunData }) {
  const narrow = useNarrow();
  const ordered = run.configurations.toSorted(
    (a, b) => (b.codePassRate ?? -1) - (a.codePassRate ?? -1),
  );
  return (
    <Grid columns={narrow ? 1 : 2}>
      <Item>
        <Section title="Task correctness vs average cost" look="list">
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
          <Text look="note" text={omittedWords(run)} />
        </Section>
      </Item>
      <Item>
        <Section title="Configurations" look="list">
          <Rows
            label="Configurations"
            columns={CONFIGURATIONS}
            rows={ordered.map((one) => configurationRow(run, one))}
            firstOpen={ordered.slice(0, 1).map((one) => one.name)}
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
  const timedOut = timedOutOf(run.cells.flatMap((cell) => cell.trials)) > 0;
  return (
    <Section
      title="By scorer"
      look="group"
      beside={
        <Facts look="note">Mean of {trials} per task and configuration</Facts>
      }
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
          {/* The judge is the one scorer of a run: a card for a second is drawn when there is one. */}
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
          text={`Task correctness is the share of trials the task's own checks passed; Judge, the share the judge${run.judgeModel === undefined ? "" : ` (${run.judgeModel})`} passed, whose verdicts are unvalidated. A dash: nothing decided the trials.`}
        />
      </Stack>
    </Section>
  );
}

/** Beside the run's id: the file of its trials, and the way to run the suite again. */
const Actions = ({ run }: { readonly run: RunData | undefined }) => (
  <>
    <Button
      look="ghost"
      size="large"
      disabled={run === undefined}
      onClick={() =>
        run !== undefined && download(`${run.runId}.csv`, trialsCsv(run))
      }
    >
      <Icon name="outside" />
      Export CSV
    </Button>
    <Off
      text="Open trials"
      about="opens the tasks of the trials"
      size="large"
      icon="outside"
    />
    <RunPopover word="Re-run" suite={run?.suite.slug ?? "<suite>"} />
  </>
);

const Result = ({ run }: { readonly run: RunData }) => (
  <>
    <RunCard
      lead="Overall recommendation"
      name={undefined}
      why="No configuration is recommended yet: the numbers below are what was measured"
      facts={factsOf(run)}
      overall={{
        label: "Overall",
        value: undefined,
        note: "No overall score is worked out yet",
      }}
    />
    <Words />
    <Compared run={run} />
    <ByScorer run={run} />
  </>
);

export function RunResult(props: {
  readonly factory: string;
  /** The suite the address names: where the way back leads. */
  readonly suite: string;
  readonly asked: string;
  readonly data: BenchmarksData;
}) {
  const { factory, suite, asked, data } = props;
  const { run, runProblem } = data;
  return (
    <Stack gap="large">
      <ThingHead
        back={{
          text: run?.suite.name ?? suite,
          to: placeOf(factory, "benchmarks", run?.suite.slug ?? suite),
        }}
        title={run?.runId ?? asked}
        mono
        action={<Actions run={run} />}
      >
        {run !== undefined && (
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
        )}
      </ThingHead>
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
