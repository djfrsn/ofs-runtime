/**
 * Scorers: the rubrics that grade a sample of this factory's tasks, how often a task passes each,
 * and whether a person's labels agree with it. `/<factory>/scorers/<slug>` opens one. It reads and
 * changes nothing: what the design has and the control room cannot do yet is drawn off.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ButtonLink } from "../../kit/button.tsx";
import { Card } from "../../kit/card.tsx";
import { FilterSign, OffFilter } from "../../kit/choices.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { ScoreKpi } from "../../kit/score-kpi.tsx";
import { FootCard } from "../../kit/notice.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { CardNote, CardWords, LinkCard } from "../../kit/link-card.tsx";
import { Group, Panel } from "../../kit/panel.tsx";
import { Sparkline } from "../../kit/sparkline.tsx";
import { Hint } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { Trend } from "../../kit/trend.tsx";
import { useServices } from "../../shell/services.ts";
import { Off } from "../../kit/off.tsx";
import { placeOf, useNarrow } from "../../shell/places.ts";
import { costValue, percentWords } from "../../kit/board-words.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { Detail } from "./detail.tsx";
import { LabelWalk } from "./label.tsx";
import { NEW, NewScorer } from "./new.tsx";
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

const NO_COST = {
  judgeCalls: 0,
  usd: null,
  estimatedUsd: null,
  notReported: 0,
  average: null,
};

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
    minSamples: 0,
    minAgreement: 0,
    labelled: 0,
    graded: 0,
    cost: NO_COST,
    rubricUnclear: false,
  })),
};

const ABOUT = "Rubrics that grade a sample of tasks.";

/** The part of the address after a scorer's name that opens its label walk. */
const LABEL = "label";

/** No part after the page in the address: the list. */
const HERE: readonly string[] = [];

/** Where the reader is: the page, and the scorer that is open on it. */
export function crumbs({ factory, rest = HERE }: PageProps): readonly Crumb[] {
  const [slug, part] = rest;
  if (slug === undefined) return [{ label: TITLE }];
  const list = { label: TITLE, to: placeOf(factory, "scorers") };
  if (slug === NEW && part === undefined)
    return [list, { label: "New scorer" }];
  if (part !== LABEL) return [list, { label: slug }];
  return [
    list,
    { label: slug, to: placeOf(factory, "scorers", slug) },
    { label: "Label" },
  ];
}

/** The design filters by these; the read has one factory and no filter. */
const Filters = () => (
  <Row apart>
    <Row gap="small">
      <FilterSign />
      <OffFilter name="Repo" value="All" about="filters by repository" />
      <OffFilter name="Automation" value="All" about="filters by automation" />
      <OffFilter name="Worker" value="All" about="filters by worker" />
    </Row>
    <OffFilter
      value="Last 12 weeks"
      about="chooses the time the numbers are of"
      icon="clock"
    />
  </Row>
);

function Totals({ data }: { readonly data: ScorersData }) {
  const narrow = useNarrow();
  const totals = totalsOf(data);
  const { lowest, passRate, validated, labelled, scorers, over } = totals;
  const time = over === "all time" ? "of all time" : `of the last ${over}`;
  const of = scorers === 1 ? "1 scorer" : `${scorers} scorers`;
  const scored = data.tasksScored;
  return (
    <Grid columns={narrow ? 2 : 4}>
      <Item>
        <Card>
          <ScoreKpi
            label="Overall pass rate"
            info={`The share of the verdicts ${time} that passed, over the validated scorers.`}
            value={passRate === null ? null : percentWords(passRate)}
            note={
              validated === 0
                ? "No validated scorer yet"
                : `Over ${validated} validated of ${of}`
            }
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            label="Tasks evaluated"
            info={`How many tasks any scorer scored: ${time}.`}
            value={scored === undefined ? null : scored.toLocaleString("en-US")}
            note={
              scored === undefined
                ? "The server does not count the tasks"
                : `Scored by any scorer in ${over}`
            }
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            label="Lowest pass rate"
            info="The validated scorer that passed the smallest share of what it scored."
            value={lowest === undefined ? null : percentWords(lowest.rate)}
            note={
              lowest === undefined
                ? "No validated scorer has a verdict"
                : `${lowest.scorer.slug} · validated`
            }
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            label="Validated"
            info="A scorer is validated when a person agrees often enough with its verdicts on the tasks it failed."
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
  const hidden = scorer.grades === undefined;
  const drawn = !hidden && weekly?.some((week) => week.verdicts > 0) === true;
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
            hidden && scorer.graded > 0
              ? "Its grades are hidden until it is validated"
              : weekly === undefined
                ? "The server does not give the weeks"
                : "No verdict in the last 12 weeks"
          }
        />
      )}
      <CardNote
        text={`${scoredWords(counted)} · ${costValue(scorer.cost) ?? "no cost reported"}`}
      />
    </LinkCard>
  );
}

function PassRates({ data }: { readonly data: ScorersData }) {
  const { times, series } = weeklyTrend(data.scorers);
  return (
    <Panel title="Pass rate by scorer" action="Last 12 weeks" close>
      <Trend
        title="Pass rate by scorer"
        named="Week of"
        times={times}
        series={series}
        several
        empty={
          data.scorers.every(({ grades }) => grades === undefined)
            ? "No scorer is validated yet, so no grade is shown"
            : data.scorers.some(({ weekly }) => weekly !== undefined)
              ? "No validated scorer gave a verdict in the last 12 weeks"
              : "The server does not give the weeks"
        }
      />
    </Panel>
  );
}

/** The numbers and the chart: closer to each other than the groups of cards under them are. */
const Over = ({ data }: { readonly data: ScorersData }) => (
  <Stack>
    <Filters />
    <Totals data={data} />
    <PassRates data={data} />
  </Stack>
);

function Groups(props: {
  readonly factory: string;
  readonly data: ScorersData;
}) {
  const { factory, data } = props;
  const narrow = useNarrow();
  return (
    <>
      <Group title="Built-in" note="Ship with every factory">
        <Hint
          text="The built-in scorer, quality, is under Custom in a factory that has it"
          detail="It is a file of the factory, as every scorer. ofs doctor prints the command that adds it to a factory without it."
        />
      </Group>
      <Group title="Custom">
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
      </Group>
      <Group
        title="Judges"
        note="Scorers other features ask for a verdict. Not in the pass-rate chart."
      >
        <Hint
          text="No feature asks a scorer for a verdict yet"
          detail="Not built yet."
        />
      </Group>
      <FootCard
        icon="file"
        text="Scorer definitions live in scorers/<slug>/scorer.md in the factory's repository. They are read-only here; change them in your editor and the next sampled task uses the new rubric."
        action={
          <Off
            text="Open scorers/ in editor"
            about="opens the folder of the scorers"
            icon="outside"
            size="full"
          />
        }
      />
    </>
  );
}

/** The way to the form that drafts a scorer. */
const NewLink = (props: { readonly factory: string }) => (
  <ButtonLink
    look="primary"
    text="New scorer"
    icon={<Icon name="add" />}
    to={{ kind: "inside", path: placeOf(props.factory, "scorers", NEW) }}
  />
);

/** The page's own head, and what follows it at once. */
const Head = (props: {
  readonly factory: string;
  readonly children?: ReactNode;
}) => (
  <Stack>
    <ThingHead
      title={TITLE}
      about={ABOUT}
      action={<NewLink factory={props.factory} />}
    />
    {props.children}
  </Stack>
);

const NoScorer = () => (
  <Empty
    what="This factory has no scorer yet."
    next="A scorer is a file of the factory: a rubric and its labels. To add the built-in one, quality, run ofs doctor: it prints the command that copies it to scorers/quality/scorer.md, where you can edit it. Then ofs score <task> --scorer quality scores a task that has ended."
    action={<Command command="ofs doctor" />}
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
      <Head factory={factory}>
        {data.scorers.length > 0 && <Over data={data} />}
      </Head>
      {data.scorers.length === 0 ? (
        <NoScorer />
      ) : (
        <Groups factory={factory} data={data} />
      )}
    </Stack>
  );
}

export function Page({ factory, rest = HERE }: PageProps) {
  const [slug, part] = rest;
  if (slug !== undefined && part === LABEL)
    return <LabelWalk factory={factory} slug={slug} />;
  // The form has this address: a scorer cannot be drafted with the name, and one that has it is
  // reached by its label walk and the commands.
  if (slug === NEW && part === undefined)
    return <NewScorer factory={factory} />;
  return <Scorers factory={factory} slug={slug} />;
}

function Scorers(props: {
  readonly factory: string;
  readonly slug: string | undefined;
}) {
  const { factory, slug } = props;
  const { ask } = useServices();
  const query = useQuery(scorersQuery(ask, factory));
  const { data: known, isError, dataUpdatedAt } = query;
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        <Head factory={factory} />
        <Unavailable
          what="The server's answer about the scorers cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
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
