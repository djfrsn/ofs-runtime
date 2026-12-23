/**
 * Scorers: how the judges of this factory's tasks decide, how often a task passes each, and whether
 * a person's labels agree with it. `?scorer=<slug>` opens one. It reads and changes nothing: where
 * a person would act it shows the command, or a button that is off until the control room can.
 */
import { useQuery } from "@tanstack/react-query";
import { Button, ButtonLink, NotBuiltYet } from "../../kit/button.tsx";
import { Card, Section } from "../../kit/card.tsx";
import { Chart } from "../../kit/chart.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { numberText } from "../../kit/format.ts";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { Sparkline } from "../../kit/sparkline.tsx";
import { Stat } from "../../kit/stat.tsx";
import { Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { Detail } from "./detail.tsx";
import { Validation } from "./parts.tsx";
import {
  percentOf,
  ratesOf,
  TREND_WEEKS,
  totalsOf,
  trendOf,
  weeklyChart,
} from "./figures.ts";
import { type ScorerData, type ScorersData, scorersQuery } from "./reads.ts";
import { placeOf, useNarrow, useSearch } from "./search.ts";

/** Laid out and not shown while the real ones load, so that each part holds a place. */
const PLACEHOLDER: ScorersData = {
  now: "",
  filesRead: true,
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
export const about =
  "The judges of this factory's tasks: how often a task passes each, and whether a person agrees.";

/** What stands beside the page's title. */
export const Action = () => (
  <Row gap="small">
    <NotBuiltYet text="New scorer" about="writes a scorer's file" />
    <Popover
      title="Score a task"
      trigger={<Button size="large">Score a task</Button>}
    >
      <Text text="In your terminal, with the id or the ticket key of a task that has ended:" />
      <Command command="ofs score <task>" />
    </Popover>
  </Row>
);

/** `up 4.3 points`, against the four weeks before. */
export function trendWords(trend: number): string {
  if (trend === 0) return "unchanged";
  const points = numberText(Math.abs(trend), "points");
  return `${trend > 0 ? "up" : "down"} ${points}`;
}

function Totals({ scorers }: { readonly scorers: readonly ScorerData[] }) {
  const narrow = useNarrow();
  const totals = totalsOf(scorers);
  const { lowest } = totals;
  const count = scorers.length;
  return (
    <Grid columns={narrow ? 2 : 4}>
      <Item>
        <Card>
          <Stat
            label="Overall pass rate"
            value={totals.passRate === null ? null : percentOf(totals.passRate)}
            unit="%"
            note={`Over every verdict · ${totals.validated} of ${count} validated`}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Verdicts"
            value={totals.verdicts}
            note="Since the factory's first task"
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Lowest scorer"
            value={null}
            {...(lowest !== undefined && { name: lowest.slug })}
            note={
              lowest?.passRate == null
                ? "No scorer has a verdict yet"
                : `${percentOf(lowest.passRate)}% pass rate`
            }
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <Stat
            label="Improving scorers"
            value={totals.withTrend === 0 ? null : totals.improving}
            {...(totals.withTrend > 0 && { unit: `of ${totals.withTrend}` })}
            note={`The last ${TREND_WEEKS} weeks against the ${TREND_WEEKS} before`}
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
  const { slug, verdicts, passRate, weekly } = scorer;
  const trend = trendOf(scorer);
  const drawn = weekly?.some((week) => week.verdicts > 0) === true;
  return (
    <Section
      title={scorer.name}
      level={3}
      look="thing"
      under={
        <Facts look="mono">
          <Fact label={slug} />
        </Facts>
      }
      action={
        <ButtonLink
          to={placeOf(factory, "scorers", { scorer: slug })}
          size="small"
          text="Open"
        />
      }
    >
      <Stack gap="snug">
        <Row gap="small">
          <Validation scorer={scorer} />
        </Row>
        {drawn && weekly !== undefined ? (
          <Sparkline values={ratesOf(weekly)} />
        ) : (
          <Facts look="note">No verdict in the last 12 weeks</Facts>
        )}
        <Facts look="small">
          <Fact
            value={numberText(verdicts)}
            unit={verdicts === 1 ? "verdict" : "verdicts"}
          />
          {passRate !== null && (
            <Fact value={`${percentOf(passRate)}%`} unit="passed" />
          )}
          {trend !== undefined && (
            <Fact label={`${trendWords(trend)} in ${TREND_WEEKS} weeks`} />
          )}
        </Facts>
      </Stack>
    </Section>
  );
}

function List(props: {
  readonly factory: string;
  readonly scorers: readonly ScorerData[];
}) {
  const { factory, scorers } = props;
  const narrow = useNarrow();
  return (
    <Stack>
      <Totals scorers={scorers} />
      <Card>
        <Chart
          title="Pass rate by scorer"
          axis="Week from"
          unit="%"
          data={weeklyChart(scorers)}
          empty="No scorer gave a verdict in the last 12 weeks"
        />
      </Card>
      <Section
        title="Scorers"
        // The page has the same name: two parts of one page have two names.
        name="Scorer cards"
        look="group"
        beside={<CountPill count={scorers.length} label="scorers" />}
      >
        <Grid columns={narrow ? 1 : 3}>
          {scorers.map((scorer) => (
            <Item key={scorer.slug}>
              <ScorerCard factory={factory} scorer={scorer} />
            </Item>
          ))}
        </Grid>
      </Section>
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
  return <List factory={factory} scorers={data.scorers} />;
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
