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
import { Hint } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { Trend as TrendChart } from "../../kit/trend.tsx";
import { titledOf } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import { Off } from "../../kit/off.tsx";
import { placeOf, useNarrow } from "../../shell/places.ts";
import { costValue, dayWords, percentWords } from "../../kit/board-words.ts";
import {
  costNote,
  countedOf,
  ofWords,
  ratesOf,
  samplingWords,
  scoredWords,
  shareWords,
  underOf,
} from "./figures.ts";
import { Validation } from "./parts.tsx";
import type { ScorerData, ScorersData, VerdictData } from "./reads.ts";
import { ValidationCard } from "./validation-card.tsx";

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

const verdictRow = (factory: string, verdict: VerdictData): RowsRow => {
  const of = titledOf({ ...verdict, id: verdict.taskId });
  const under = underOf(verdict);
  return {
    id: `${verdict.taskId} ${verdict.target} ${verdict.at}`,
    to: taskAddress(factory, verdict.taskId),
    cells: {
      task: {
        text: of.text,
        of,
        strong: true,
        ...(under !== undefined && { under }),
      },
      result: verdict.passed
        ? { text: "Pass", state: "ok", bare: true, why: verdict.reason }
        : { text: "Fail", state: "fail", bare: true, why: verdict.reason },
      score: { text: undefined, why: NOT_WITH_A_VERDICT },
      label: { text: verdict.label },
      time: { text: undefined, why: NOT_WITH_A_VERDICT },
      cost: { text: undefined, why: NOT_WITH_A_VERDICT },
    },
  };
};

/** How often a person is on the judge's side, on the tasks it failed: this decides. */
function OnFailed({ scorer }: { readonly scorer: ScorerData }) {
  const { agreement } = scorer;
  return (
    <ScoreKpi
      label="Agreement"
      info="How often you were on the judge's side of the passing score, on the tasks the judge failed. Agreement on tasks it passed decides nothing: nearly all work passes."
      value={agreement === undefined ? null : shareWords(agreement.failed)}
      note={
        agreement === undefined
          ? "No labels compared yet"
          : `On tasks it failed · ${ofWords(agreement.failed)} · ${scorer.validated ? "validated" : "unvalidated"}`
      }
    />
  );
}

/** Of a validated scorer its pass rate; of another only how many tasks it graded. */
function Graded({ scorer }: { readonly scorer: ScorerData }) {
  const counted = countedOf(scorer);
  if (scorer.grades === undefined)
    return (
      <ScoreKpi
        label="Tasks graded"
        info="How many tasks this scorer graded, all time. What it said of them is hidden until it is validated."
        value={scorer.graded.toLocaleString("en-US")}
        note="Its grades are hidden until it is validated"
      />
    );
  return (
    <ScoreKpi
      label="Pass rate"
      info="The share of this scorer's verdicts of the last 12 weeks that passed."
      value={counted.passRate === null ? null : percentWords(counted.passRate)}
      note={scoredWords(counted)}
    />
  );
}

function Numbers({ scorer }: { readonly scorer: ScorerData }) {
  const narrow = useNarrow();
  return (
    <Grid columns={narrow ? 1 : 3}>
      <Item>
        <Card>
          <Graded scorer={scorer} />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            label="All-time scorer cost"
            info="What this scorer's judge calls cost, those that gave no verdict and those of a second judgement too."
            value={costValue(scorer.cost)}
            note={costNote(scorer.cost)}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          {scorer.validated ? (
            <OnFailed scorer={scorer} />
          ) : (
            <ScoreKpi
              label="Labels done"
              info="How many of the tasks it graded have your label, under its rubric as it is now."
              value={String(scorer.labelled)}
              unit={`of ${scorer.minSamples}`}
              note="Those on tasks it failed decide"
            />
          )}
        </Card>
      </Item>
    </Grid>
  );
}

function Trend({ scorer }: { readonly scorer: ScorerData }) {
  const [shown, setShown] = useState("rate");
  const weekly = scorer.weekly ?? [];
  const hidden = scorer.grades === undefined;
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
          hidden
            ? "Hidden until the scorer is validated"
            : scorer.weekly === undefined
              ? "The server does not give the weeks"
              : "No verdict in the last 12 weeks"
        }
      />
    </Panel>
  );
}

/** In the place of the scored tasks: that they were graded, and why nothing more is said. */
const Hidden = ({ scorer }: { readonly scorer: ScorerData }) => (
  <Panel title="Scored tasks">
    <Hint
      text={
        scorer.graded === 0
          ? "This scorer has scored no task yet"
          : `${scorer.graded.toLocaleString("en-US")} ${scorer.graded === 1 ? "task" : "tasks"} graded. What it said of them is hidden until it is validated`
      }
      detail="A grade nobody has checked would lean on whoever reads it. The labels you give decide whether it can be trusted."
    />
  </Panel>
);

function Scored(props: {
  readonly factory: string;
  readonly scorer: ScorerData;
}) {
  const { factory, scorer } = props;
  const [shown, setShown] = useState("all");
  const last = scorer.grades?.last ?? [];
  const pass = last.filter((verdict) => verdict.passed);
  const fail = last.filter((verdict) => !verdict.passed);
  const verdicts = { all: last, pass, fail }[shown] ?? last;
  return (
    <Panel
      title="Scored tasks"
      close
      action={
        <Off
          text={`View all ${scorer.graded.toLocaleString("en-US")} (all time)`}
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
                {scorer.grades === undefined ? (
                  <Hidden scorer={scorer} />
                ) : (
                  <Scored factory={factory} scorer={scorer} />
                )}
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
