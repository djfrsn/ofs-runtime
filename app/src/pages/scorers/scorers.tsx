/**
 * Scorers: the rubrics that grade a sample of this factory's tasks, how often a task passes each,
 * and whether a person's labels agree with it. `/<factory>/scorers/<slug>` opens one. It reads and
 * changes nothing: what the design has and the control room cannot do yet is drawn off.
 */
import { useQuery } from "@tanstack/react-query";
import { Card, Section } from "../../kit/card.tsx";
import { OffFilter } from "../../kit/choices.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Facts } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Kpi } from "../../kit/kpi.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { CardNote, CardWords, LinkCard } from "../../kit/link-card.tsx";
import { Sparkline } from "../../kit/sparkline.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { Trend } from "../../kit/trend.tsx";
import { useServices } from "../../shell/services.ts";
import { Off, Split } from "../measure/parts.tsx";
import { placeOf, useNarrow } from "../measure/search.ts";
import { percentWords } from "../measure/words.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { Detail } from "./detail.tsx";
import {
  countedOf,
  ratesOf,
  samplingWords,
  scoredWords,
  totalsOf,
  weeklyTrend,
} from "./figures.ts";
import { Validation } from "./parts.tsx";
import { type ScorerData, type ScorersData, scorersQuery } from "./reads.ts";

const TITLE = "Scorers";

/** Laid out and not shown while the real ones load, so that each part holds a place. */
const PLACEHOLDER: ScorersData = {
  now: "",
  filesRead: true,
  tasksScored: 0,
  scorers: ["first", "second", "third"].map((slug) => ({
    factory: { id: "" },
    slug,
    name: slug,
    validated: false,
    state: "state",
    verdicts: 0,
    passed: 0,
    passRate: null,
    last: [],
  })),
};

const ABOUT = "Rubrics that grade a sample of tasks.";

/** No part after the page in the address: the list. */
const HERE: readonly string[] = [];

/** Where the reader is: the page, and the scorer that is open on it. */
export function crumbs({ factory, rest = HERE }: PageProps): readonly Crumb[] {
  const [slug] = rest;
  if (slug === undefined) return [{ label: TITLE }];
  return [{ label: TITLE, to: placeOf(factory, "scorers") }, { label: slug }];
}

/** The design filters by these; the read has one factory and no filter. */
const Filters = () => (
  <Row apart>
    <Row gap="small">
      <Facts look="note">
        <Icon name="funnel" />
      </Facts>
      <OffFilter name="Repo" value="All" about="filters by repository" />
      <OffFilter name="Automation" value="All" about="filters by automation" />
      <OffFilter name="Worker" value="All" about="filters by worker" />
    </Row>
    <Off
      text="Last 12 weeks"
      about="chooses the time the numbers are of"
      icon="clock"
      after="open"
    />
  </Row>
);

function Totals({ data }: { readonly data: ScorersData }) {
  const narrow = useNarrow();
  const totals = totalsOf(data);
  const { lowest, passRate, validated, labelled, scorers } = totals;
  const of = scorers === 1 ? "1 scorer" : `${scorers} scorers`;
  const scored = data.tasksScored;
  return (
    <Grid columns={narrow ? 2 : 4}>
      <Item>
        <Card>
          <Kpi
            label="Overall pass rate"
            info="The share of all verdicts of the last 12 weeks that passed, over every scorer."
            value={passRate === null ? null : percentWords(passRate)}
            note={
              scored === undefined
                ? `Across ${of}`
                : `Across ${scored.toLocaleString("en-US")} scored ${scored === 1 ? "task" : "tasks"}; ${of}`
            }
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Kpi
            label="Tasks evaluated"
            info="How many tasks any scorer scored in the last 12 weeks."
            value={scored === undefined ? null : scored.toLocaleString("en-US")}
            note="Scored by any scorer in 12 weeks"
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Kpi
            label="Lowest pass rate"
            info="The scorer that passed the smallest share of what it scored."
            value={lowest === undefined ? null : percentWords(lowest.rate)}
            note={
              lowest === undefined
                ? "No scorer has a verdict yet"
                : `${lowest.scorer.slug} · ${lowest.scorer.validated ? "validated" : "unvalidated"}`
            }
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Kpi
            label="Validated"
            info="A scorer is validated when its verdicts agree with a person's labels often enough."
            value={String(validated)}
            unit={`of ${scorers}`}
            note={
              labelled === 0
                ? "None is being labelled"
                : `${labelled} still being labelled`
            }
          />
        </Card>
      </Item>
    </Grid>
  );
}

function ScorerCard(props: {
  readonly factory: string;
  readonly scorer: ScorerData;
  /** Its place among the scorers: its colour, here as in the chart. */
  readonly series: number;
}) {
  const { factory, scorer, series } = props;
  const { slug, weekly, config } = scorer;
  const counted = countedOf(scorer);
  const drawn = weekly?.some((week) => week.verdicts > 0) === true;
  return (
    <LinkCard
      to={placeOf(factory, "scorers", slug)}
      name={slug}
      value={counted.passRate === null ? null : percentWords(counted.passRate)}
      valueName="pass rate"
      foot={
        <>
          <Validation scorer={scorer} />
          <span>{config === undefined ? "" : samplingWords(config)}</span>
        </>
      }
    >
      <CardWords text={config?.description ?? scorer.name} />
      {drawn && weekly !== undefined ? (
        <Sparkline values={ratesOf(weekly)} series={series} dashed />
      ) : (
        <CardNote
          text={
            weekly === undefined
              ? "The server does not give the weeks"
              : "No verdict in the last 12 weeks"
          }
        />
      )}
      <CardNote text={scoredWords(counted)} />
    </LinkCard>
  );
}

const Aside = ({ text }: { readonly text: string }) => (
  <Facts look="note">{text}</Facts>
);

function PassRates({ data }: { readonly data: ScorersData }) {
  const { times, series } = weeklyTrend(data.scorers);
  return (
    <Section
      title="Pass rate by scorer"
      look="list"
      under={
        <Facts look="note">
          Weekly. Built-in scorers are solid lines, custom scorers dashed.
        </Facts>
      }
      action={<Facts look="note">Last 12 weeks</Facts>}
    >
      <Trend
        title="Pass rate by scorer"
        named="Week of"
        times={times}
        series={series}
        several
        empty={
          data.scorers.some(({ weekly }) => weekly !== undefined)
            ? "No scorer gave a verdict in the last 12 weeks"
            : "The server does not give the weeks"
        }
      />
    </Section>
  );
}

function List(props: { readonly factory: string; readonly data: ScorersData }) {
  const { factory, data } = props;
  const narrow = useNarrow();
  return (
    <Stack>
      <Filters />
      <Totals data={data} />
      <PassRates data={data} />
      <Section
        title="Built-in"
        look="group"
        beside={<Aside text="Ship with every factory" />}
      >
        <Hint
          text="No scorer ships with a factory yet"
          detail="Not built yet: every scorer is a file of the factory."
        />
      </Section>
      <Section
        title="Custom"
        look="group"
        beside={<Aside text="Defined in this factory's repository" />}
      >
        <Grid columns={narrow ? 1 : 3}>
          {data.scorers.map((scorer, index) => (
            <Item key={scorer.slug}>
              <ScorerCard
                factory={factory}
                scorer={scorer}
                series={index + 1}
              />
            </Item>
          ))}
        </Grid>
      </Section>
      <Section
        title="Judges"
        look="group"
        beside={
          <Aside text="Scorers other features ask for a verdict. Not in the pass-rate chart." />
        }
      >
        <Hint
          text="No feature asks a scorer for a verdict yet"
          detail="Not built yet."
        />
      </Section>
      <Card look="line">
        <Split>
          <Facts look="note">
            <Icon name="file" />
          </Facts>
          <Text
            look="note"
            text="Scorer definitions live in scorers/<slug>/scorer.md in the factory's repository. They are read-only here; change them in your editor and the next sampled task uses the new rubric."
          />
          <Off
            text="Open scorers/ in editor"
            about="opens the folder of the scorers"
            icon="outside"
            size="large"
          />
        </Split>
      </Card>
    </Stack>
  );
}

const NewScorer = () => (
  <Off
    text="New scorer"
    about="writes a scorer's file"
    look="primary"
    size="large"
    icon="add"
  />
);

const NoScorer = () => (
  <Empty
    what="This factory has no scorer yet."
    next="A scorer is a file of the factory, scorers/<name>/scorer.md: a rubric and its labels. Once it is there, score a task that has ended."
    action={<Command command="ofs score <task>" />}
  />
);

function Shown(props: {
  readonly factory: string;
  readonly data: ScorersData;
  readonly slug: string | undefined;
}) {
  const { factory, data, slug } = props;
  if (slug !== undefined)
    return <Detail factory={factory} data={data} slug={slug} />;
  return (
    <Stack gap="large">
      <ThingHead title={TITLE} about={ABOUT} action={<NewScorer />} />
      {data.scorers.length === 0 ? (
        <NoScorer />
      ) : (
        <List factory={factory} data={data} />
      )}
    </Stack>
  );
}

export function Page({ factory, rest = HERE }: PageProps) {
  const { ask } = useServices();
  const query = useQuery(scorersQuery(ask, factory));
  const [slug] = rest;
  const { data: known, isError, dataUpdatedAt } = query;
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        <ThingHead title={TITLE} about={ABOUT} action={<NewScorer />} />
        <Unavailable
          what="The server's answer about the scorers cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui --next" />}
        />
      </Stack>
    );
  if (known === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the scorers" }}>
        <Shown factory={factory} data={PLACEHOLDER} slug={undefined} />
      </Content>
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Shown factory={factory} data={known} slug={slug} />
    </Content>
  );
}
