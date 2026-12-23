/** One scorer: its numbers, its course, its agreement record, its latest verdicts, and its file. */
import { type ReactNode, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Card, Section } from "../../kit/card.tsx";
import { Chart } from "../../kit/chart.tsx";
import { Command } from "../../kit/command.tsx";
import { Empty } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { KeyValue, type Pair } from "../../kit/key-value.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { Stat } from "../../kit/stat.tsx";
import type { Column, TableRow } from "../../kit/table-order.ts";
import { Table } from "../../kit/table.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { taskAddress } from "../../shell/address.ts";
import {
  percentOf,
  ratesOf,
  targetWords,
  TREND_WEEKS,
  trendOf,
  weekName,
} from "./figures.ts";
import type {
  ConfigData,
  ScorerData,
  ScorersData,
  VerdictData,
} from "./reads.ts";
import { Validation } from "./parts.tsx";
import { placeOf, useNarrow } from "./search.ts";

const number = (value: number | null, unit?: string) =>
  unit === undefined
    ? ({ type: "number", value } as const)
    : ({ type: "number", value, unit } as const);

const text = (words: string) => ({ type: "text", text: words }) as const;

const share = (value: number | null) =>
  number(value === null ? null : percentOf(value), "%");

const VERDICTS: readonly Column[] = [
  { id: "task", label: "Task", type: "link", size: "small" },
  { id: "result", label: "Result", type: "status", size: "small" },
  { id: "label", label: "Label", type: "text", size: "small" },
  { id: "target", label: "Scored", type: "text", size: "medium" },
  { id: "reason", label: "The judge's reason", type: "text" },
  { id: "at", label: "When", type: "time", size: "medium" },
];

const verdictRow = (factory: string, verdict: VerdictData): TableRow => ({
  id: `${verdict.taskId} ${verdict.target} ${verdict.at}`,
  cells: {
    task: {
      type: "link",
      text: verdict.taskId,
      to: { kind: "inside", path: taskAddress(factory, verdict.taskId) },
    },
    result: verdict.passed
      ? { type: "status", tone: "good", word: "Passed" }
      : { type: "status", tone: "bad", word: "Failed" },
    label: text(verdict.label),
    target: text(verdict.target),
    reason: text(verdict.reason),
    at: { type: "time", at: verdict.at },
  },
});

function Numbers({ scorer }: { readonly scorer: ScorerData }) {
  const narrow = useNarrow();
  const { passRate, verdicts, passed, agreement } = scorer;
  const trend = trendOf(scorer);
  return (
    <Grid columns={narrow ? 2 : 4}>
      <Item>
        <Card>
          <Stat
            label="Pass rate"
            value={passRate === null ? null : percentOf(passRate)}
            unit="%"
            {...(trend !== undefined && {
              change: {
                by: trend,
                unit: "points",
                against: `the ${TREND_WEEKS} weeks before`,
              },
            })}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat label="Verdicts" value={verdicts} note={`${passed} passed`} />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Agreement with a person"
            value={
              agreement?.agreement == null
                ? null
                : percentOf(agreement.agreement)
            }
            unit="%"
            note={
              agreement === undefined
                ? "No agreement record yet"
                : `Over ${agreement.n} labelled ${agreement.n === 1 ? "pair" : "pairs"}`
            }
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Scorer cost"
            value={null}
            notBuilt
            note="What its judge cost is not counted yet"
          />
        </Card>
      </Item>
    </Grid>
  );
}

function Course({ scorer }: { readonly scorer: ScorerData }) {
  const [shown, setShown] = useState("rate");
  const weekly = scorer.weekly ?? [];
  const drawn = weekly.some((week) => week.verdicts > 0);
  const chart = (
    <Chart
      title="Pass rate by week"
      axis="Week from"
      unit="%"
      data={{
        kind: "line",
        categories: drawn ? weekly.map(({ from }) => weekName(from)) : [],
        series: [{ label: scorer.slug, values: ratesOf(weekly) }],
      }}
      empty="No verdict in the last 12 weeks"
    />
  );
  return (
    <Card>
      <Tabs
        label="What the chart shows"
        look="pill"
        value={shown}
        onChange={setShown}
        items={[
          { value: "rate", label: "Pass rate", content: chart },
          // The cost of a judge's turns is not summed by scorer yet.
          { value: "cost", label: "Daily cost", content: null, disabled: true },
        ]}
      />
    </Card>
  );
}

function agreementPairs({ agreement }: ScorerData): Pair[] {
  if (agreement === undefined) return [];
  const { n, minSamples, minAgreement, computedAt } = agreement;
  return [
    { label: "Labelled pairs", value: number(n) },
    { label: "Pairs it needs", value: number(minSamples) },
    { label: "Agreement", value: share(agreement.agreement) },
    { label: "Agreement it needs", value: share(minAgreement) },
    { label: "Cohen's kappa", value: number(agreement.kappa) },
    { label: "Computed", value: { type: "time", at: computedAt ?? null } },
  ];
}

const validateCommand = (slug: string) =>
  `ofs score agreement ${slug} --labels <file>`;

const Agreement = ({ scorer }: { readonly scorer: ScorerData }) => (
  <Section
    title="Agreement with a person's labels"
    look="list"
    beside={<Validation scorer={scorer} />}
    action={
      <Popover
        title="Validate this scorer"
        trigger={<Button size="small">How to validate</Button>}
      >
        <Text text="Label the tasks it scored yourself, in a file of task ids and labels. Then, in your terminal:" />
        <Command command={validateCommand(scorer.slug)} />
      </Popover>
    }
    foot={<Facts look="note">{scorer.state}</Facts>}
    footLook="sentence"
  >
    <KeyValue
      pairs={agreementPairs(scorer)}
      empty="No agreement record yet: every verdict of this scorer is unvalidated."
    />
  </Section>
);

const Verdicts = (props: {
  readonly factory: string;
  readonly scorer: ScorerData;
}) => (
  <Section
    title="Latest verdicts"
    look="list"
    beside={<CountPill count={props.scorer.last.length} label="shown" />}
    action={<Facts look="note">the ten latest, newest first</Facts>}
  >
    <Table
      label="Latest verdicts"
      columns={VERDICTS}
      rows={props.scorer.last.map((verdict) =>
        verdictRow(props.factory, verdict),
      )}
      empty="This scorer has given no verdict yet"
    />
  </Section>
);

const LABELS: readonly Column[] = [
  { id: "label", label: "Label", type: "text", size: "medium" },
  { id: "score", label: "Score", type: "number", size: "small" },
  { id: "passes", label: "Counts as", type: "status", size: "small" },
  { id: "means", label: "What it means", type: "text" },
];

function configPairs(config: ConfigData): Pair[] {
  return [
    { label: "Scores", value: text(targetWords(config.target)) },
    {
      label: "Sampling",
      value: text(`${config.samplingRate}% of the tasks that end`),
    },
    { label: "Judge's model", value: text(config.model ?? "") },
    { label: "Passes at a score of", value: number(config.passingScore) },
    {
      label: "Validated at",
      value: text(
        `${config.minSamples} labelled pairs, ${percentOf(config.minAgreement)}% agreement`,
      ),
    },
    { label: "Rubric digest", value: text(config.rubricDigest) },
  ];
}

function Config(props: {
  readonly config: ConfigData | undefined;
  readonly filesRead: boolean;
}) {
  const { config, filesRead } = props;
  if (config === undefined)
    return filesRead ? (
      <Empty
        what="The factory's files have no scorer of this name."
        next="Its verdicts are from a scorer that was renamed or taken away. They stay in the log."
      />
    ) : (
      <Empty
        what="The factory's files could not be read, so how this scorer scores is not shown."
        next="The Blueprint says what is wrong with the files."
      />
    );
  return (
    <Stack>
      <Section title="How it scores" look="list">
        <KeyValue pairs={configPairs(config)} />
      </Section>
      <Section
        title="Labels"
        look="list"
        beside={<CountPill count={config.labels.length} label="labels" />}
      >
        <Table
          label="Labels"
          columns={LABELS}
          rows={config.labels.map(({ value, score, description = "" }) => ({
            id: value,
            cells: {
              label: text(value),
              score: number(score),
              passes:
                score >= config.passingScore
                  ? { type: "status", tone: "good", word: "Passed" }
                  : { type: "status", tone: "bad", word: "Failed" },
              means: text(description),
            },
          }))}
        />
      </Section>
    </Stack>
  );
}

const Back = ({ factory }: { readonly factory: string }): ReactNode => (
  <Row gap="small">
    <Icon name="previous" size="small" />
    <Link text="All scorers" to={placeOf(factory, "scorers")} small />
  </Row>
);

export function Detail(props: {
  readonly factory: string;
  readonly data: ScorersData;
  readonly slug: string;
}) {
  const { factory, data, slug } = props;
  const [tab, setTab] = useState("details");
  const scorer = data.scorers.find((one) => one.slug === slug);
  if (scorer === undefined)
    return (
      <Stack>
        <Back factory={factory} />
        <Empty
          what={`This factory has no scorer ${slug}.`}
          next="It may have been renamed, or the address has a mistake in it."
        />
      </Stack>
    );
  const { config } = scorer;
  return (
    <Stack>
      <Back factory={factory} />
      <Section
        title={scorer.name}
        look="thing"
        beside={<Validation scorer={scorer} />}
        under={
          <Facts look="mono">
            <Fact label={scorer.slug} />
            {config !== undefined && (
              <Fact label={`scores ${targetWords(config.target)}`} />
            )}
          </Facts>
        }
      >
        <Text text={config?.description ?? ""} />
      </Section>
      <Numbers scorer={scorer} />
      <Tabs
        label="Parts of the scorer"
        value={tab}
        onChange={setTab}
        items={[
          {
            value: "details",
            label: "Details",
            content: (
              <Stack>
                <Course scorer={scorer} />
                <Agreement scorer={scorer} />
                <Verdicts factory={factory} scorer={scorer} />
              </Stack>
            ),
          },
          {
            value: "config",
            label: "Config",
            content: <Config config={config} filesRead={data.filesRead} />,
          },
        ]}
      />
    </Stack>
  );
}
