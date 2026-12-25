/**
 * One scorer, as the design's board has it: its numbers, its trend, its validation, the tasks it
 * scored last and the proposals from them; and under Config what its file says.
 */
import { useState } from "react";
import { Card } from "../../kit/card.tsx";
import { Choices } from "../../kit/choices.tsx";
import { Empty } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { FileText } from "../../kit/file-text.tsx";
import { ScoreKpi } from "../../kit/score-kpi.tsx";
import { Panel } from "../../kit/panel.tsx";
import { Grid, Item, Stack } from "../../kit/layout.tsx";
import { Rows, type RowsColumn, type RowsRow } from "../../kit/rows.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Link } from "../../kit/link.tsx";
import { Hint } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { Trend as TrendChart } from "../../kit/trend.tsx";
import { taskAddress } from "../../shell/address.ts";
import { Off } from "../../kit/off.tsx";
import { placeOf, useNarrow } from "../../shell/places.ts";
import { dateWords, dayWords, percentWords } from "../../kit/board-words.ts";
import {
  countedOf,
  ratesOf,
  samplingWords,
  scoredWords,
  underOf,
} from "./figures.ts";
import { Validation } from "./parts.tsx";
import type { ScorerData, ScorersData, VerdictData } from "./reads.ts";

/** The verdict has no score, time or cost of its own yet: those columns hold a dash. */
const VERDICTS: readonly RowsColumn[] = [
  { id: "task", label: "Task", share: 34.03 },
  { id: "result", label: "Result", share: 10.8 },
  { id: "score", label: "Score", share: 9.9 },
  { id: "label", label: "Classification", share: 20.5 },
  { id: "time", label: "Run time", share: 12 },
  { id: "cost", label: "Cost", end: true },
];

const NOT_WITH_A_VERDICT = "Not recorded with a verdict yet";

const verdictRow = (factory: string, verdict: VerdictData): RowsRow => ({
  id: `${verdict.taskId} ${verdict.target} ${verdict.at}`,
  to: taskAddress(factory, verdict.taskId),
  cells: {
    task: {
      text: verdict.title ?? verdict.taskId,
      strong: true,
      under: underOf(verdict),
    },
    result: verdict.passed
      ? { text: "Pass", state: "ok", bare: true, why: verdict.reason }
      : { text: "Fail", state: "fail", bare: true, why: verdict.reason },
    score: { text: undefined, why: NOT_WITH_A_VERDICT },
    label: { text: verdict.label },
    time: { text: undefined, why: NOT_WITH_A_VERDICT },
    cost: { text: undefined, why: NOT_WITH_A_VERDICT },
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
          <ScoreKpi
            label="Pass rate"
            info="The share of this scorer's verdicts of the last 12 weeks that passed."
            value={
              counted.passRate === null ? null : percentWords(counted.passRate)
            }
            note={scoredWords(counted)}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            label="All-time scorer cost"
            info="What the scorer's observer cost. Not counted yet."
            value={null}
            notBuilt
            note={`${scorer.verdicts.toLocaleString("en-US")} ${scorer.verdicts === 1 ? "verdict" : "verdicts"} all time · its cost is not counted yet`}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            label="Agreement"
            info="How often the scorer chose the label a person chose for the same task."
            value={
              agreement?.agreement == null
                ? null
                : percentWords(agreement.agreement)
            }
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
  const counted = weekly.every((week) => week.tasks !== undefined);
  return (
    <Panel
      title="Trend"
      under="Weekly pass rate and the daily cost of running this scorer's observer"
      action={
        <Choices
          label="What the trend is of"
          look="segments"
          value={shown}
          onChange={setShown}
          items={[
            { value: "rate", label: "Pass rate" },
            // The cost of an observer's turns is not summed by scorer yet.
            { value: "cost", label: "Daily cost", notBuilt: true },
          ]}
        />
      }
    >
      <TrendChart
        title="Weekly pass rate"
        named="Week of"
        times={weekly.map(({ from }) => dayWords(from))}
        series={[{ label: "Pass rate", values: ratesOf(weekly) }]}
        {...(counted && {
          count: {
            label: "Tasks scored",
            values: weekly.map(({ tasks }) => tasks ?? null),
          },
        })}
        empty={
          scorer.weekly === undefined
            ? "The server does not give the weeks"
            : "No verdict in the last 12 weeks"
        }
      />
    </Panel>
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
      : `Validated at ${minSamples} labels and ${percentWords(minAgreement)} agreement`,
    config === undefined
      ? ""
      : `Bound to rubric ${config.rubricDigest.slice(0, 6)}${config.model === undefined ? "" : ` and the judge model ${config.model}`}; changing either makes it stale`,
    computedAt === undefined ? "" : `Computed ${dateWords(computedAt)}`,
  ].filter((fact) => fact !== "");
}

function ValidationCard(props: {
  readonly factory: string;
  readonly scorer: ScorerData;
}) {
  const { factory, scorer } = props;
  const narrow = useNarrow();
  const { agreement } = scorer;
  return (
    <Panel
      title="Validation"
      action={
        <Facts look="note">
          <Fact
            state={scorer.validated ? "ok" : "warn"}
            label={scorer.validated ? "validated" : "unvalidated"}
          />
          {agreement?.agreement != null && (
            <Fact label={`${percentWords(agreement.agreement)} with you`} />
          )}
          <Link
            text="Label its tasks"
            to={{
              kind: "inside",
              path: placeOf(factory, "scorers", scorer.slug, "label"),
            }}
            small
          />
        </Facts>
      }
      under={`Whether ${scorer.slug} agrees with you, on the tasks you labelled yourself.`}
      foot={
        <>
          {agreement === undefined ? (
            <span>No agreement record yet</span>
          ) : (
            recordFacts(scorer).map((fact) => <span key={fact}>{fact}</span>)
          )}
          <span data-line>{scorer.state}</span>
        </>
      }
    >
      <Grid columns={narrow ? 1 : 3}>
        {NOT_SPLIT.map(([label, why]) => (
          <Item key={label}>
            <ScoreKpi label={label} value={null} notBuilt small note={why} />
          </Item>
        ))}
      </Grid>
    </Panel>
  );
}

function Scored(props: {
  readonly factory: string;
  readonly scorer: ScorerData;
}) {
  const { factory, scorer } = props;
  const [shown, setShown] = useState("all");
  const { last } = scorer;
  const pass = last.filter((verdict) => verdict.passed);
  const fail = last.filter((verdict) => !verdict.passed);
  const verdicts = { all: last, pass, fail }[shown] ?? last;
  return (
    <Panel
      title="Scored tasks"
      close
      action={
        <Off
          text={`View all ${scorer.verdicts.toLocaleString("en-US")} (all time)`}
          about="lists every task this scorer scored"
          look="link"
        />
      }
      under={`The ${last.length} most recent tasks this scorer scored. Score, run time and cost are not recorded with a verdict yet.`}
    >
      <Stack gap="small">
        <Choices
          label="Which scored tasks are shown"
          look="chips"
          value={shown}
          onChange={setShown}
          items={[
            { value: "all", label: "All", count: last.length },
            { value: "pass", label: "Pass", count: pass.length },
            { value: "fail", label: "Fail", count: fail.length },
            // No verdict says how sure its judge was.
            { value: "flagged", label: "Flagged", notBuilt: true },
          ]}
        />
        <Rows
          label="Scored tasks"
          columns={VERDICTS}
          rows={verdicts.map((verdict) => verdictRow(factory, verdict))}
          empty="This scorer has scored no such task yet"
        />
      </Stack>
    </Panel>
  );
}

const Proposals = ({ scorer }: { readonly scorer: ScorerData }) => (
  <Panel
    title="Proposals from its failed tasks"
    under={`What self-improvement proposed from the tasks ${scorer.slug} failed.`}
  >
    <Hint
      text="Not built yet"
      detail="A proposal does not say which scorer's verdicts it came from."
    />
  </Panel>
);

const OpenInEditor = () => (
  <Off
    text="Open in editor"
    about="opens the scorer's file"
    icon="outside"
    size="full"
  />
);

function Config(props: {
  readonly scorer: ScorerData;
  readonly filesRead: boolean;
}) {
  const { scorer, filesRead } = props;
  const { config } = scorer;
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
  if (config.rubric === undefined)
    return (
      <Empty
        what="The server does not send the text of this scorer's file."
        next="It is of an older version than this page. Stop the control room and start it again."
      />
    );
  return (
    <FileText
      name={config.file ?? `scorers/${scorer.slug}/scorer.md`}
      text={config.rubric}
      action={<OpenInEditor />}
    />
  );
}

/** `scorers/quality/scorer.md · Observer <model> · Samples 20% of tasks at implement and review`. */
const About = ({ scorer }: { readonly scorer: ScorerData }) => (
  <Facts look="mono">
    <Fact label={scorer.config?.file ?? `scorers/${scorer.slug}/scorer.md`} />
    {scorer.config?.model !== undefined && (
      <Fact label={`Observer ${scorer.config.model}`} />
    )}
    {scorer.config !== undefined && (
      <Fact
        label={samplingWords(scorer.config, true)}
        known={samplingWords(scorer.config, true, String)}
      />
    )}
  </Facts>
);

export function Detail(props: {
  readonly factory: string;
  readonly data: ScorersData;
  readonly slug: string;
}) {
  const { factory, data, slug } = props;
  const [tab, setTab] = useState("details");
  const scorer = data.scorers.find((one) => one.slug === slug);
  const back = { text: "Scorers", to: placeOf(factory, "scorers") };
  if (scorer === undefined)
    return (
      <Stack gap="large">
        <ThingHead back={back} title={slug} mono />
        <Empty
          what={`This factory has no scorer ${slug}.`}
          next="It may have been renamed, or the address has a mistake in it."
        />
      </Stack>
    );
  return (
    <Stack>
      <ThingHead
        back={back}
        title={scorer.slug}
        mono
        beside={
          <>
            <Validation scorer={scorer} />
            <Facts look="note">Custom</Facts>
          </>
        }
        about={scorer.config?.description}
        action={<OpenInEditor />}
      >
        <About scorer={scorer} />
      </ThingHead>
      <Tabs
        label="Parts of the scorer"
        look="page"
        of="thing"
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
                <ValidationCard factory={factory} scorer={scorer} />
                <Scored factory={factory} scorer={scorer} />
                <Proposals scorer={scorer} />
              </Stack>
            ),
          },
          {
            value: "config",
            label: "Config",
            content: <Config scorer={scorer} filesRead={data.filesRead} />,
          },
        ]}
      />
    </Stack>
  );
}
