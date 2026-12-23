/**
 * One scorer, as the design's board has it: its numbers, its trend, its validation, the tasks it
 * scored last and the proposals from them; and under Config what its file says.
 */
import { type ReactNode, useState } from "react";
import { Card, Divider, Section } from "../../kit/card.tsx";
import { Chart } from "../../kit/chart.tsx";
import { Empty } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { timeText } from "../../kit/format.ts";
import { Icon } from "../../kit/icon.tsx";
import { KeyValue, type Pair } from "../../kit/key-value.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Stat } from "../../kit/stat.tsx";
import type { Column, TableRow } from "../../kit/table-order.ts";
import { Table } from "../../kit/table.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { taskAddress } from "../../shell/address.ts";
import { Off, percentOf } from "../measure/parts.tsx";
import { placeOf, useNarrow } from "../measure/search.ts";
import {
  countedOf,
  ratesOf,
  samplingWords,
  scoredWords,
  targetWords,
  weekName,
} from "./figures.ts";
import { Validation } from "./parts.tsx";
import type {
  ConfigData,
  ScorerData,
  ScorersData,
  VerdictData,
} from "./reads.ts";

const number = (value: number | null, unit?: string) =>
  unit === undefined
    ? ({ type: "number", value } as const)
    : ({ type: "number", value, unit } as const);

const text = (words: string) => ({ type: "text", text: words }) as const;

/** The verdict has no score, time or cost of its own yet: those columns hold a dash. */
const VERDICTS: readonly Column[] = [
  { id: "task", label: "Task", type: "link" },
  { id: "result", label: "Result", type: "status", size: "small" },
  { id: "score", label: "Score", type: "number", size: "small" },
  { id: "label", label: "Classification", type: "text", size: "medium" },
  { id: "time", label: "Run time", type: "number", size: "small" },
  { id: "cost", label: "Cost", type: "number", size: "small" },
];

const verdictRow = (factory: string, verdict: VerdictData): TableRow => ({
  id: `${verdict.taskId} ${verdict.target} ${verdict.at}`,
  cells: {
    task: {
      type: "link",
      text: verdict.title ?? verdict.taskId,
      to: { kind: "inside", path: taskAddress(factory, verdict.taskId) },
    },
    result: verdict.passed
      ? { type: "status", tone: "good", word: "Pass" }
      : { type: "status", tone: "bad", word: "Fail" },
    score: number(null),
    label: text(verdict.label),
    time: number(null),
    cost: number(null),
  },
});

function Numbers({ scorer }: { readonly scorer: ScorerData }) {
  const narrow = useNarrow();
  const { agreement } = scorer;
  const counted = countedOf(scorer);
  return (
    <Grid columns={narrow ? 1 : 3}>
      <Item>
        <Card>
          <Stat
            label="Pass rate"
            value={
              counted.passRate === null ? null : percentOf(counted.passRate)
            }
            unit="%"
            note={scoredWords(counted)}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="All-time scorer cost"
            value={null}
            notBuilt
            note="What its observer cost is not counted yet"
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Agreement"
            value={
              agreement?.agreement == null
                ? null
                : percentOf(agreement.agreement)
            }
            unit="%"
            note={
              agreement === undefined
                ? "No labels yet"
                : `With you on ${agreement.n} labelled · ${scorer.validated ? "validated" : "unvalidated"}`
            }
          />
        </Card>
      </Item>
    </Grid>
  );
}

function Trend({ scorer }: { readonly scorer: ScorerData }) {
  const [shown, setShown] = useState("rate");
  const weekly = scorer.weekly ?? [];
  const drawn = weekly.some((week) => week.verdicts > 0);
  const chart = (
    <Chart
      title="Weekly pass rate"
      axis="Week from"
      unit="%"
      data={{
        kind: "line",
        categories: drawn ? weekly.map(({ from }) => weekName(from)) : [],
        series: [{ label: "Pass rate", values: ratesOf(weekly) }],
      }}
      empty={
        scorer.weekly === undefined
          ? "The server does not give the weeks"
          : "No verdict in the last 12 weeks"
      }
    />
  );
  return (
    <Section
      title="Trend"
      look="list"
      under={
        <Facts look="note">
          Weekly pass rate and the daily cost of running this scorer's observer
        </Facts>
      }
    >
      <Tabs
        label="What the trend is of"
        look="pill"
        value={shown}
        onChange={setShown}
        items={[
          { value: "rate", label: "Pass rate", content: chart },
          // The cost of an observer's turns is not summed by scorer yet.
          { value: "cost", label: "Daily cost", content: null, disabled: true },
        ]}
      />
    </Section>
  );
}

/** The record has one agreement over every label: these three of the design are not worked out. */
const NOT_SPLIT = [
  [
    "On tasks it failed",
    "The record does not tell failed tasks from passed ones",
  ],
  [
    "On tasks it passed",
    "The record does not tell passed tasks from failed ones",
  ],
  ["Same label twice", "No verdict is asked for a second time"],
] as const;

function recordFacts(scorer: ScorerData): string[] {
  const { agreement, config } = scorer;
  if (agreement === undefined) return [];
  const { n, kappa, minSamples, minAgreement, computedAt } = agreement;
  return [
    kappa === null ? "" : `Kappa ${kappa.toFixed(2)}`,
    `${n} ${n === 1 ? "label" : "labels"}`,
    minSamples === null || minAgreement === null
      ? ""
      : `Validated at ${minSamples} labels and ${percentOf(minAgreement)}% agreement`,
    config === undefined
      ? ""
      : `Bound to rubric ${config.rubricDigest.slice(0, 6)}${config.model === undefined ? "" : ` and the judge model ${config.model}`}; changing either makes it stale`,
    computedAt === undefined ? "" : `Computed ${timeText(computedAt)}`,
  ].filter((fact) => fact !== "");
}

function ValidationCard({ scorer }: { readonly scorer: ScorerData }) {
  const narrow = useNarrow();
  const { agreement } = scorer;
  return (
    <Section
      title="Validation"
      look="list"
      action={
        <Facts look="small">
          <Fact
            state={scorer.validated ? "ok" : "warn"}
            label={scorer.validated ? "validated" : "unvalidated"}
          />
          {agreement?.agreement != null && (
            <Fact label={`${percentOf(agreement.agreement)}% with you`} />
          )}
        </Facts>
      }
      under={
        <Facts look="note">
          Whether {scorer.slug} agrees with you, on the tasks you labelled
          yourself.
        </Facts>
      }
      foot={<Facts look="note">{scorer.state}</Facts>}
      footLook="sentence"
    >
      <Stack gap="snug">
        <Grid columns={narrow ? 1 : 3}>
          {NOT_SPLIT.map(([label, why]) => (
            <Item key={label}>
              <Stat label={label} value={null} notBuilt note={why} />
            </Item>
          ))}
        </Grid>
        <Divider quiet />
        {agreement === undefined ? (
          <Facts look="note">No agreement record yet</Facts>
        ) : (
          <Facts look="note" between="wide">
            {recordFacts(scorer).map((fact) => (
              <Fact key={fact} label={fact} />
            ))}
          </Facts>
        )}
      </Stack>
    </Section>
  );
}

function Scored(props: {
  readonly factory: string;
  readonly scorer: ScorerData;
}) {
  const { factory, scorer } = props;
  const [shown, setShown] = useState("all");
  const { last } = scorer;
  const table = (verdicts: readonly VerdictData[]) => (
    <Table
      label="Scored tasks"
      columns={VERDICTS}
      rows={verdicts.map((verdict) => verdictRow(factory, verdict))}
      empty="This scorer has scored no such task yet"
    />
  );
  const pass = last.filter((verdict) => verdict.passed);
  const fail = last.filter((verdict) => !verdict.passed);
  return (
    <Section
      title="Scored tasks"
      look="list"
      action={
        <Off
          text={`View all ${scorer.verdicts.toLocaleString("en-US")} (all time)`}
          about="lists every task this scorer scored"
        />
      }
      under={
        <Facts look="note">
          The {last.length} most recent verdicts of this scorer. Score, run time
          and cost are not recorded with a verdict yet.
        </Facts>
      }
    >
      <Tabs
        label="Which verdicts are shown"
        look="pill"
        value={shown}
        onChange={setShown}
        items={[
          { value: "all", label: `All ${last.length}`, content: table(last) },
          { value: "pass", label: `Pass ${pass.length}`, content: table(pass) },
          { value: "fail", label: `Fail ${fail.length}`, content: table(fail) },
          // No verdict says how sure its judge was.
          { value: "flagged", label: "Flagged", content: null, disabled: true },
        ]}
      />
    </Section>
  );
}

const Proposals = ({ scorer }: { readonly scorer: ScorerData }) => (
  <Section
    title="Proposals from its failed tasks"
    look="list"
    under={
      <Facts look="note">
        What self-improvement proposed from the tasks {scorer.slug} failed.
      </Facts>
    }
  >
    <Hint
      text="Not built yet"
      detail="A proposal does not say which scorer's verdicts it came from."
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
    { label: "Sampling", value: text(`${config.samplingRate}% of tasks`) },
    { label: "Observer's model", value: text(config.model ?? "") },
    { label: "Passes at a score of", value: number(config.passingScore) },
    {
      label: "Validated at",
      value: text(
        `${config.minSamples} labels, ${percentOf(config.minAgreement)}% agreement`,
      ),
    },
    { label: "Rubric digest", value: text(config.rubricDigest) },
  ];
}

function Config(props: {
  readonly slug: string;
  readonly config: ConfigData | undefined;
  readonly filesRead: boolean;
}) {
  const { slug, config, filesRead } = props;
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
    <Section
      title={`scorers/${slug}/scorer.md`}
      look="list"
      beside={
        <Facts look="note">
          <Fact label="Read-only" />
        </Facts>
      }
      action={
        <Off
          text="Open in editor"
          about="opens the scorer's file"
          icon="outside"
        />
      }
      under={
        <Facts look="note">
          What the file says, without its rubric: the text itself is not sent to
          this page yet.
        </Facts>
      }
    >
      <Stack>
        <KeyValue pairs={configPairs(config)} />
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
                  ? { type: "status", tone: "good", word: "Pass" }
                  : { type: "status", tone: "bad", word: "Fail" },
              means: text(description),
            },
          }))}
        />
      </Stack>
    </Section>
  );
}

const Back = ({ factory }: { readonly factory: string }): ReactNode => (
  <Row gap="small">
    <Icon name="previous" size="small" />
    <Link text="Scorers" to={placeOf(factory, "scorers")} small />
  </Row>
);

/** `scorers/quality/scorer.md · Observer <model> · Samples 20% of tasks at implement and review`. */
const About = ({ scorer }: { readonly scorer: ScorerData }) => (
  <Stack gap="small">
    <Text text={scorer.config?.description ?? ""} />
    <Facts look="mono">
      <Fact label={`scorers/${scorer.slug}/scorer.md`} />
      {scorer.config?.model !== undefined && (
        <Fact label={`Observer ${scorer.config.model}`} />
      )}
      {scorer.config !== undefined && (
        <Fact label={samplingWords(scorer.config, true)} />
      )}
    </Facts>
  </Stack>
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
  return (
    <Stack>
      <Back factory={factory} />
      <Section
        title={scorer.slug}
        look="group"
        beside={
          <Row gap="small">
            <Validation scorer={scorer} />
            <Facts look="note">Custom</Facts>
          </Row>
        }
        under={<About scorer={scorer} />}
      >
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
                  <Numbers scorer={scorer} />
                  <Trend scorer={scorer} />
                  <ValidationCard scorer={scorer} />
                  <Scored factory={factory} scorer={scorer} />
                  <Proposals scorer={scorer} />
                </Stack>
              ),
            },
            {
              value: "config",
              label: "Config",
              content: (
                <Config
                  slug={scorer.slug}
                  config={scorer.config}
                  filesRead={data.filesRead}
                />
              ),
            },
          ]}
        />
      </Section>
    </Stack>
  );
}
