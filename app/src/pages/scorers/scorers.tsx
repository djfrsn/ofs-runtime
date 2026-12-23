/**
 * Scorers: the rubrics that grade a sample of this factory's tasks, how often a task passes each,
 * and whether a person's labels agree with it. `?scorer=<slug>` opens one. It reads and changes
 * nothing: what the design has and the control room cannot do yet is drawn off.
 */
import { useQuery } from "@tanstack/react-query";
import { Card, Section } from "../../kit/card.tsx";
import { Chart } from "../../kit/chart.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Facts } from "../../kit/facts.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Sparkline } from "../../kit/sparkline.tsx";
import { Stat } from "../../kit/stat.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import { Off, percentOf } from "../measure/parts.tsx";
import { placeOf, useNarrow, useSearch } from "../measure/search.ts";
import type { PageProps } from "../registry.ts";
import { Detail } from "./detail.tsx";
import { Validation } from "./parts.tsx";
import {
  countedOf,
  ratesOf,
  samplingWords,
  scoredWords,
  totalsOf,
  weeklyChart,
} from "./figures.ts";
import { type ScorerData, type ScorersData, scorersQuery } from "./reads.ts";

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

/** The line under the page's title. */
export const about = "Rubrics that grade a sample of tasks.";

/** What stands beside the page's title: the list's button, or the one of a scorer that is open. */
export function Action() {
  const open = useSearch().get("scorer") !== null;
  return open ? (
    <Off
      text="Open in editor"
      about="opens the scorer's file"
      size="large"
      icon="outside"
    />
  ) : (
    <Off
      text="New scorer"
      about="writes a scorer's file"
      look="primary"
      size="large"
      icon="add"
    />
  );
}

/** The design filters by these; the read has one factory and no filter. */
const Filters = () => (
  <Row apart>
    <Row gap="small">
      <Off text="Repo · All" about="filters by repository" icon="open" />
      <Off text="Automation · All" about="filters by automation" icon="open" />
      <Off text="Worker · All" about="filters by worker" icon="open" />
    </Row>
    <Off
      text="Last 12 weeks"
      about="chooses the time the numbers are of"
      icon="open"
    />
  </Row>
);

function Totals({ data }: { readonly data: ScorersData }) {
  const narrow = useNarrow();
  const totals = totalsOf(data);
  const { lowest, passRate, validated, labelled, scorers } = totals;
  const of = scorers === 1 ? "1 scorer" : `${scorers} scorers`;
  return (
    <Grid columns={narrow ? 2 : 4}>
      <Item>
        <Card>
          <Stat
            label="Overall pass rate"
            value={passRate === null ? null : percentOf(passRate)}
            unit="%"
            note={`Across ${totals.verdicts.toLocaleString("en-US")} verdicts of ${of}`}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Tasks evaluated"
            value={data.tasksScored ?? null}
            note="Scored by any scorer in 12 weeks"
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Lowest pass rate"
            value={lowest === undefined ? null : percentOf(lowest.rate)}
            unit="%"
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
          <Stat
            label="Validated"
            value={validated}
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
}) {
  const { factory, scorer } = props;
  const { slug, weekly, config } = scorer;
  const counted = countedOf(scorer);
  const drawn = weekly?.some((week) => week.verdicts > 0) === true;
  return (
    <Section
      title={slug}
      level={3}
      look="thing"
      beside={
        <Link
          text="Open"
          to={placeOf(factory, "scorers", { scorer: slug })}
          small
        />
      }
      action={
        <Facts look="lead">
          {counted.passRate === null ? "–" : `${percentOf(counted.passRate)}%`}
        </Facts>
      }
      foot={
        <Row apart gap="small">
          <Validation scorer={scorer} />
          <Facts look="note">
            {config === undefined ? "" : samplingWords(config)}
          </Facts>
        </Row>
      }
    >
      <Stack gap="snug">
        <Text text={config?.description ?? scorer.name} />
        {drawn && weekly !== undefined ? (
          <Sparkline values={ratesOf(weekly)} />
        ) : (
          <Facts look="note">
            {weekly === undefined
              ? "The server does not give the weeks"
              : "No verdict in the last 12 weeks"}
          </Facts>
        )}
        <Facts look="note">{scoredWords(counted)}</Facts>
      </Stack>
    </Section>
  );
}

const Aside = ({ text }: { readonly text: string }) => (
  <Facts look="note">{text}</Facts>
);

function List(props: { readonly factory: string; readonly data: ScorersData }) {
  const { factory, data } = props;
  const narrow = useNarrow();
  return (
    <Stack>
      <Filters />
      <Totals data={data} />
      <Card>
        <Chart
          title="Pass rate by scorer"
          axis="Week from"
          unit="%"
          data={weeklyChart(data.scorers)}
          empty={
            data.scorers.some(({ weekly }) => weekly !== undefined)
              ? "No scorer gave a verdict in the last 12 weeks"
              : "The server does not give the weeks"
          }
        />
        <Text look="note" text="Weekly, over the last 12 weeks." />
      </Card>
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
          {data.scorers.map((scorer) => (
            <Item key={scorer.slug}>
              <ScorerCard factory={factory} scorer={scorer} />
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
        <Row apart>
          <Text
            look="note"
            text="Scorer definitions live in scorers/<slug>/scorer.md in the factory's repository. They are read-only here; change them in your editor and the next sampled task uses the new rubric."
          />
          <Off
            text="Open scorers/ in editor"
            about="opens the folder of the scorers"
            icon="outside"
          />
        </Row>
      </Card>
    </Stack>
  );
}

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
  readonly slug: string | null;
}) {
  const { factory, data, slug } = props;
  if (slug !== null)
    return <Detail factory={factory} data={data} slug={slug} />;
  if (data.scorers.length === 0) return <NoScorer />;
  return <List factory={factory} data={data} />;
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const query = useQuery(scorersQuery(ask, factory));
  const slug = useSearch().get("scorer");
  const { data: known, isError, dataUpdatedAt } = query;
  if (known === undefined && isError)
    return (
      <Unavailable
        what="The server's answer about the scorers cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui --next" />}
      />
    );
  if (known === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the scorers" }}>
        <Shown factory={factory} data={PLACEHOLDER} slug={null} />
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
