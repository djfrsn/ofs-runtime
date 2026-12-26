/**
 * What follows from a benchmark run, to the board `BenchResult`: which configuration is best, which
 * is most efficient and which costs least, or that the run cannot tell; each configuration with its
 * scores; and each task under each configuration. The numbers and the sentences are the report's
 * (`src/measure/verdict.ts`): this only sets them out.
 */
import { ModelWords } from "../../kit/agent-mark.tsx";
import { modelWords } from "../../kit/model-name.ts";
import {
  atLeastWords,
  dateWords,
  moneyWords,
  percentWords,
  scoreWords,
} from "../../kit/board-words.ts";
import { Card } from "../../kit/card.tsx";
import { type HeatRow, Heatmap } from "../../kit/heatmap.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Notice } from "../../kit/notice.tsx";
import { Group, Panel, Panels } from "../../kit/panel.tsx";
import {
  LeadRange,
  ResultCard,
  ResultFacts,
  ResultLead,
  ResultPick,
} from "../../kit/result-card.tsx";
import { Rows, type RowsColumn, type RowsRow } from "../../kit/rows.tsx";
import { Scatter } from "../../kit/scatter.tsx";
import { Text } from "../../kit/text.tsx";
import { useNarrow } from "../../shell/places.ts";
import { cellTrial, countsOf, durationWords } from "./figures.ts";
import { boxOf, markOf, seriesOf } from "./marks.tsx";
import type { RunData, SuiteData } from "./reads.ts";
import { type RunPlace, trialAddress, trialsAddress } from "./trials.tsx";
import type { VerdictConfigurationData, VerdictData } from "./verdict-reads.ts";

interface VerdictProps {
  readonly run: RunData;
  readonly verdict: VerdictData;
  /** The suite as the factory's files have it now, when they have it. */
  readonly suite: SuiteData | undefined;
  readonly place: RunPlace;
}

/** A configuration as the run has it: with what it overrides. */
const inRun = (run: RunData, name: string | undefined) =>
  run.configurations.find((one) => one.name === name);

function costFact(run: RunData) {
  const { costUsd, costReported, ran } = countsOf(run);
  return {
    label: "Total cost",
    value: costUsd === null ? "Not known" : atLeastWords(costUsd),
    under:
      costReported === ran
        ? "Local estimate"
        : `Reported by ${costReported} of ${ran} trials`,
  };
}

const minutesWords = (seconds: number) => {
  const minutes = Math.round((seconds / 60) * 10) / 10;
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
};

/** The six facts of a run, three abreast, in the order of the board. */
const factsOf = (run: RunData, { trials }: VerdictData) => [
  {
    label: "Counted trials",
    value: `${trials.counted} of ${trials.planned}`,
    under: trials.notes.join(". "),
  },
  costFact(run),
  {
    label: "Run time",
    value: durationWords(run.startedAt, run.endedAt),
    under: run.startedAt === undefined ? undefined : dateWords(run.startedAt),
  },
  {
    label: "Time limit",
    value:
      run.limitSeconds === undefined
        ? undefined
        : minutesWords(run.limitSeconds),
    under: run.limitSeconds === undefined ? undefined : "Each trial",
  },
  {
    label: "Factory commit",
    value: run.commit?.slice(0, 7),
    under: run.branch,
  },
  { label: "Started by", value: run.startedBy },
];

const BEST = "Highest quality";

/** What is named first: the winner, that there is none, or why the run names nothing. */
function Lead({ run, verdict, suite }: VerdictProps) {
  const { recommendation, why = "" } = verdict;
  if (recommendation === undefined)
    return <ResultLead label={BEST} name="No recommendation" text={why} />;
  const { winner, lead, text } = recommendation;
  if (winner === undefined)
    return (
      <>
        <ResultLead label={BEST} name="No clear winner" text={text} />
        <LeadRange
          left={lead.over}
          right={lead.of}
          low={lead.low}
          high={lead.high}
        />
      </>
    );
  const overall = verdict.configurations.find(
    ({ name }) => name === winner,
  )?.overall;
  return (
    <ResultLead
      label={BEST}
      before={boxOf(inRun(run, winner), suite)}
      name={winner}
      mono
      {...(overall && {
        value: { text: scoreWords(overall.value), label: "Overall" },
      })}
      text={text}
    />
  );
}

function Picks({ run, verdict, suite }: VerdictProps) {
  const { recommendation, summary } = verdict;
  if (recommendation === undefined) return <Text text={summary} />;
  const { efficient, cheapest, trades, unknownCost } = recommendation;
  const markFor = (name: string | undefined) => markOf(inRun(run, name), suite);
  return (
    <>
      <ResultPick
        label="Most efficient"
        before={markFor(efficient.name)}
        {...efficient}
        lines={trades}
      />
      <ResultPick
        label="Lowest cost option"
        before={markFor(cheapest.name)}
        {...cheapest}
      />
      {unknownCost !== undefined && (
        <ResultPick label="Cost not known" text={unknownCost} />
      )}
      <ResultPick label="Summary" text={summary} />
    </>
  );
}

/** The columns of the table; Quality only where a validated scorer graded the trials. */
const columnsOf = (graded: boolean): RowsColumn[] => [
  { id: "name", label: "Configuration" },
  { id: "correct", label: "Correctness", share: graded ? 18 : 26 },
  ...(graded ? [{ id: "quality", label: "Quality", share: 16 }] : []),
  { id: "overall", label: "Overall", share: graded ? 16 : 11, sorted: true },
  { id: "cost", label: "Cost", share: 11 },
  { id: "time", label: "Time", share: 8 },
  { id: "late", label: "Out of time", share: 14 },
];

const NO_TRIAL = "No trial of it counts";

const scoreCell = (score: VerdictConfigurationData["overall"] | undefined) =>
  score === null || score === undefined
    ? { text: undefined, why: NO_TRIAL }
    : { text: scoreWords(score.value), under: { text: score.text } };

function configurationRow(
  { run, suite, place }: VerdictProps,
  one: VerdictConfigurationData,
): RowsRow {
  const { name, correctness, quality, overall, cost, time } = one;
  const { outOfTime } = one;
  const ran = inRun(run, name);
  const overrides = ran?.overrides ?? "";
  return {
    id: name,
    cells: {
      name: {
        text: name,
        before: markOf(ran, suite),
        mono: true,
        strong: true,
        under:
          overrides === ""
            ? { text: "As the factory is" }
            : { text: modelWords(overrides), known: overrides },
        way: { text: "Open its trials", to: trialsAddress(place, name) },
      },
      correct: scoreCell(correctness),
      quality: scoreCell(quality),
      overall: {
        // Overall that is correctness alone has the same range: it is said once.
        ...(quality === undefined && overall !== null
          ? { text: scoreWords(overall.value) }
          : scoreCell(overall)),
        strong: true,
      },
      cost: { text: cost.text, under: { text: cost.note } },
      time:
        time === undefined
          ? { text: undefined }
          : { text: time, under: { text: "A trial" } },
      late:
        outOfTime === undefined
          ? { text: undefined, why: "Not recorded in this report" }
          : {
              text: String(outOfTime),
              under: { text: outOfTime === 1 ? "Trial" : "Trials" },
            },
    },
  };
}

/** Why a configuration ran no trial, in the words of the run. */
const didNotRun = (run: RunData) =>
  run.configurations.flatMap(({ name, notRunReason }) =>
    notRunReason === undefined ? [] : `${name} did not run: ${notRunReason}`,
  );

function Configurations(props: VerdictProps) {
  const { run, verdict } = props;
  const reasons = didNotRun(run);
  const ordered = verdict.configurations.toSorted(
    (a, b) => (b.overall?.value ?? -1) - (a.overall?.value ?? -1),
  );
  return (
    <Panel
      title="Configurations"
      note={verdict.overall}
      look="snug"
      flush
      {...(reasons.length > 0 && {
        foot: reasons.map((reason) => (
          <span key={reason} data-line>
            {reason}
          </span>
        )),
      })}
    >
      <Rows
        label="Configurations"
        columns={columnsOf(verdict.quality !== undefined)}
        rows={ordered.map((one) => configurationRow(props, one))}
        whole
        empty="The report names no configuration"
      />
    </Panel>
  );
}

/** Drawn are those with a score and a cost that is known: a lower bound has no place on the scale. */
function Chart({ run, verdict }: VerdictProps) {
  const points = verdict.configurations.flatMap(
    ({ name, correctness, cost }) =>
      correctness === null || cost.usd === null || !cost.known
        ? []
        : [
            {
              label: name,
              x: cost.usd,
              y: correctness.value,
              likely: correctness.range,
              series: seriesOf(run, name),
            },
          ],
  );
  const left = verdict.configurations.filter(
    ({ name }) => !points.some(({ label }) => label === name),
  );
  const ranged = points.some(({ likely }) => likely !== undefined);
  return (
    <Panel
      title="Correctness and cost"
      {...(ranged && { note: "Lines show the likely range" })}
      look="snug"
    >
      <Scatter
        title="Correctness and cost"
        named="Configuration"
        x={{
          label: "Average cost a trial (local estimate)",
          write: moneyWords,
        }}
        y={{
          label: "Correctness",
          write: scoreWords,
          tick: percentWords,
          from: 0,
        }}
        top={1}
        points={points}
        empty="No configuration has both a counted trial and a known cost"
      />
      {left.length > 0 && (
        <Text
          look="note"
          text={`Not drawn: ${left
            .map(
              ({ name, correctness, cost }) =>
                `${name} (${correctness === null ? "no trial of it counts" : `cost ${cost.note.toLowerCase()}`})`,
            )
            .join("; ")}.`}
        />
      )}
    </Panel>
  );
}

const CHECK = "Check this task";

/** Where each cell of a task's row leads: to a trial of it. */
const trialsTo = (
  { run, place }: VerdictProps,
  { slug, cells }: VerdictData["tasks"][number],
) =>
  cells.map(({ configuration }) => {
    const trial = cellTrial(run, configuration, slug);
    return trial === undefined
      ? undefined
      : trialAddress(place, { configuration, task: slug, trial });
  });

/** A row for each task: how many of its trials passed under each configuration. */
const passedRows = (props: VerdictProps): HeatRow[] =>
  props.verdict.tasks.map((task) => {
    const { slug, title, check, cells } = task;
    return {
      id: slug,
      label: title === "" ? slug : title,
      warn: check && CHECK,
      values: cells.map(({ passed, counted }) =>
        counted === 0 ? null : passed / counted,
      ),
      words: cells.map(({ passed, counted }) => `${passed} of ${counted}`),
      to: trialsTo(props, task),
    };
  });

const gradeRows = (props: VerdictProps): HeatRow[] =>
  props.verdict.tasks.map((task) => {
    const { slug, title, check, cells } = task;
    return {
      id: slug,
      label: title === "" ? slug : title,
      warn: check && CHECK,
      values: cells.map(({ grade }) => grade ?? null),
      to: trialsTo(props, task),
    };
  });

function ByTask(props: VerdictProps) {
  const { verdict } = props;
  const narrow = useNarrow();
  const { check, quality, configurations } = verdict;
  const columns = configurations.map(({ name }) => name);
  const passed = (
    <Card>
      <Heatmap
        title="Task correctness"
        note="Trials passed"
        axis="Task"
        named="title"
        as="decimal"
        columns={columns}
        rows={passedRows(props)}
        empty="This run has no task or no configuration"
      />
    </Card>
  );
  return (
    <Group title="By task">
      <Stack>
        {check !== undefined && <Notice warn={CHECK} text={check} />}
        {quality === undefined ? (
          passed
        ) : (
          <Panels split="even" narrow={narrow}>
            {passed}
            <Card>
              <Heatmap
                title={quality.scorer}
                note={<ModelWords text={`Judge: ${quality.judge}`} />}
                axis="Task"
                named="title"
                as="decimal"
                columns={columns}
                under={{
                  label: "Judge",
                  values: configurations.map(({ judge }) => judge),
                }}
                rows={gradeRows(props)}
                empty="This run has no task or no configuration"
              />
            </Card>
          </Panels>
        )}
      </Stack>
    </Group>
  );
}

export const VerdictResult = (props: VerdictProps) => (
  <>
    <Stack>
      <ResultCard
        sideTitle={
          props.verdict.recommendation === undefined
            ? "Summary"
            : "Additional recommendations"
        }
        side={<Picks {...props} />}
      >
        <Lead {...props} />
        <ResultFacts facts={factsOf(props.run, props.verdict)} />
      </ResultCard>
      <Configurations {...props} />
      <Chart {...props} />
    </Stack>
    <ByTask {...props} />
  </>
);
