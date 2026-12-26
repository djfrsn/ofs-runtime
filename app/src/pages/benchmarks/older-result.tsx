/**
 * The result of a run whose report has no verdict, one of a version that worked out none: the facts
 * of the run, each configuration by what a trial cost and how often it was right, and each task under
 * each configuration, with a dash where the verdict would be.
 */
import { ButtonLink } from "../../kit/button.tsx";
import { Card } from "../../kit/card.tsx";
import { HeatLegend, Heatmap } from "../../kit/heatmap.tsx";
import { Grid, Item, Stack } from "../../kit/layout.tsx";
import { Group, Panel, PanelLines, Panels } from "../../kit/panel.tsx";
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
import { useNarrow } from "../../shell/places.ts";
import { type RunPlace, trialAddress, trialsAddress } from "./trials.tsx";
import {
  atLeastWords,
  dateWords,
  moneyWords,
  scoreWords,
} from "../../kit/board-words.ts";
import {
  cellTrial,
  countsOf,
  countWords,
  durationWords,
  heatRows,
  gradedOf,
  timedOutOf,
  trialsOf,
} from "./figures.ts";
import type { ConfigurationData, RunData, SuiteData } from "./reads.ts";
import { markOf, seriesOf } from "./marks.tsx";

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
  { place, run, suite }: RunProps,
  one: ConfigurationData,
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
        <ButtonLink
          text="Open its trials"
          size="small"
          to={{ kind: "inside", path: trialsAddress(place, one.name) }}
        />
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
  readonly place: RunPlace;
  readonly run: RunData;
  /** The suite as the factory's files have it now, when they have it. */
  readonly suite: SuiteData | undefined;
}

function Compared(props: RunProps) {
  const { run } = props;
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
          rows={ordered.map((one) => configurationRow(props, one))}
          firstOpen={ordered.slice(0, 1).map((one) => one.name)}
          empty="The report names no configuration"
        />
      </Panel>
    </Panels>
  );
}

function ByScorer({ place, run }: RunProps) {
  const narrow = useNarrow();
  const columns = run.configurations.map(({ name }) => name);
  const rows = heatRows(run).map((row) => ({
    ...row,
    to: columns.map((configuration) => {
      const trial = cellTrial(run, configuration, row.label);
      return trial === undefined
        ? undefined
        : trialAddress(place, { configuration, task: row.label, trial });
    }),
  }));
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
                rows={rows}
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
          models
          text={`Task correctness is the share of trials the task's own checks passed. A dash: nothing decided the trials. The judge${run.judgeModel === undefined ? "" : ` (${run.judgeModel})`} graded ${countWords(run.judge.verdicts, "trial")}; it is not validated, so its grades are not shown.`}
        />
      </Stack>
    </Group>
  );
}

export const OlderResult = ({ run, suite, place }: RunProps) => (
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
      <Compared run={run} suite={suite} place={place} />
    </Stack>
    <ByScorer run={run} suite={suite} place={place} />
  </>
);
