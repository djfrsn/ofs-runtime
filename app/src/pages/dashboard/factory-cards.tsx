/**
 * The factories, one card to a row in the server's order: with its counts and its cost when it can
 * work, with what stops it when it cannot; and one row for those that cannot be shown.
 */
import type { ReactNode } from "react";
import { Banner } from "../../kit/banner.tsx";
import { ButtonLink } from "../../kit/button.tsx";
import { Divider, Section } from "../../kit/card.tsx";
import { Disclosure } from "../../kit/disclosure.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { agoText, moneyText, numberText } from "../../kit/format.ts";
import { Tile, tintOf } from "../../kit/icon.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import type { Place } from "../../kit/place.ts";
import { type StateCount, StateCounts } from "../../kit/state-counts.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { type PageId, pageAddress } from "../../shell/address.ts";
import type { CardData, CostData, DashboardData } from "./reads.ts";
import type { Hold } from "./still.ts";

const placeOf = (factory: string, page: PageId): Place => ({
  kind: "inside",
  path: pageAddress(factory, page),
});

/** Whether there is a figure and some turns are not in it, so that it is the least it can be. */
function isLowerBound(cost: CostData): boolean {
  const { usd, estimatedUsd, estimated, notReported } = cost;
  if (usd !== null) return estimated + notReported > 0;
  return estimatedUsd !== null && notReported > 0;
}

/** A cost that nobody reported is never zero, and an estimate is never shown as a reported cost. */
function costWords(cost: CostData): string {
  const { usd, estimatedUsd, reported, estimated, notReported } = cost;
  if (reported + estimated + notReported === 0) return moneyText(0);
  const least = isLowerBound(cost) ? "≥ " : "";
  if (usd !== null) return least + moneyText(usd);
  if (estimatedUsd === null) return "not recorded";
  return `${least}${moneyText(estimatedUsd)} estimated`;
}

/** How many tasks of a factory are held, and how many have a gate that nobody answered yet. */
interface Waiting {
  /** Undefined where the server does not say. */
  readonly held: number | undefined;
  readonly atOpenGate: number;
}

/**
 * The seven the design has, zeros too. A task may be in a state it has no place for: at a gate that is
 * answered, until a runner takes it, or between two runs of a command that waits. Those are added
 * when there are any.
 */
function stateCounts(
  { counts, openGates, completedWeek }: CardData,
  { held, atOpenGate }: Waiting,
): StateCount[] {
  const more: StateCount[] = [
    {
      state: "none",
      label: "At an answered gate",
      count: counts.waiting_gate - atOpenGate,
    },
    { state: "run", label: "Retrying", count: counts.waiting_retry },
  ];
  return [
    { state: "warn", label: "Waiting on you", count: openGates },
    { state: "run", label: "Running", count: counts.running },
    { state: "none", label: "Queued", count: counts.queued },
    // The runtime has no such state yet: the design's place for it is kept.
    { state: "blocked", label: "Blocked", count: undefined, notBuilt: true },
    { state: "held", label: "Held", count: held },
    { state: "fail", label: "Failed", count: counts.failed },
    { state: "ok", label: "Completed · 7 days", count: completedWeek },
    ...more.filter(({ count = 0 }) => count > 0),
  ];
}

const howMany = (count: number, one: string, more: string) =>
  `${numberText(count)} ${count === 1 ? one : more}`;

/** What an older server does not say of a factory, or what cannot be known of it. */
function notKnown({ thingsToFix, fileErrors }: CardData): string[] {
  const words: string[] = [];
  if (thingsToFix === undefined && !fileErrors)
    words.push("Whether it can run on this machine: not available");
  if (fileErrors === undefined)
    words.push("Whether its files validate: not available");
  return words;
}

/** `storefront` of `example-org/storefront`, and of a repository that is only a folder. */
const folderOf = (repository: string) => repository.split("/").at(-1) ?? "";

const Repositories = ({ card }: { readonly card: CardData }) => {
  const { repositories = [] } = card;
  if (repositories.length === 0) return null;
  return (
    <Facts look="mono">
      {repositories.map((one) => (
        <Fact key={one} label={folderOf(one)} />
      ))}
    </Facts>
  );
};

interface CardProps {
  readonly card: CardData;
  readonly title: string;
  readonly hold: Hold;
  readonly waiting: Waiting;
  readonly under?: ((factory: string) => ReactNode) | undefined;
}

function CostLine({
  card,
  hold,
  under,
}: Pick<CardProps, "card" | "hold" | "under">) {
  const { today, week } = card.cost;
  return (
    <Row apart>
      <Facts look="small" between="wide">
        <Fact label="Cost today" value={costWords(today)} />
        <Fact label="Last 7 days" value={costWords(week)} />
        {(isLowerBound(today) || isLowerBound(week)) && (
          <Hint
            text="Lower bounds: some turns report no cost"
            detail="Some turns report no cost, so these are the least it can be."
          />
        )}
      </Facts>
      {under?.(card.id)}
      <div {...hold}>
        <Row gap="none">
          <Link small text="Metrics" to={placeOf(card.id, "metrics")} />
        </Row>
      </div>
    </Row>
  );
}

/** What a card says of a factory that can work: its tasks by state, and their cost. */
const Numbers = (props: Omit<CardProps, "title">) => {
  const { card, hold, waiting, under } = props;
  return (
    <div>
      <StateCounts counts={stateCounts(card, waiting)} />
      {notKnown(card).map((words) => (
        <Text key={words} look="note" text={words} />
      ))}
      <Divider quiet />
      <CostLine card={card} hold={hold} under={under} />
    </div>
  );
};

function WideCard({ card, title, hold, waiting, under }: CardProps) {
  return (
    <Section
      title={title}
      level={3}
      look="thing"
      before={<Tile icon="factory" tint={tintOf(card.id)} />}
      to={placeOf(card.id, "tasks")}
      under={<Repositories card={card} />}
      action={
        <div {...hold}>
          <Row gap="small">
            <ButtonLink
              size="small"
              text="Blueprint"
              to={placeOf(card.id, "blueprint")}
            />
            <ButtonLink
              size="small"
              look="primary"
              text="Open factory"
              to={placeOf(card.id, "tasks")}
            />
          </Row>
        </div>
      }
    >
      <Numbers card={card} hold={hold} waiting={waiting} under={under} />
    </Section>
  );
}

/** `6 days ago`, as a sentence has it; the row of a list has the short form. */
function agoWords(at: string, now: string): string {
  const short = agoText(at, now);
  if (short === "now") return "just now";
  const [, count, unit] = /^([\d,]+)([mhd])$/.exec(short) ?? [];
  if (count === undefined || unit === undefined) return short;
  const name = { m: "minute", h: "hour", d: "day" }[unit] ?? unit;
  return `${count} ${name}${count === "1" ? "" : "s"} ago`;
}

const CANNOT_START = "Tasks can't start until the files validate.";

/** The one line under what stops a factory: when its last task was started, and how many it has. */
function LastTask({ card, now }: { card: CardData; now: string }) {
  const { counts, lastTaskAt } = card;
  const tasks = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const all = howMany(tasks, "task", "tasks");
  const last =
    lastTaskAt === undefined ? "" : `Last task ${agoWords(lastTaskAt, now)} · `;
  // Under what is wrong with its files it is sentences, as the design has it: the runtime starts
  // no task of a factory that is not valid.
  if ((card.fileErrors ?? 0) > 0)
    return <Text look="note" figures text={`${CANNOT_START} ${last}${all}.`} />;
  return (
    <Facts look="note">
      <Fact label={last + all} />
    </Facts>
  );
}

function StoppedCard(
  props: Omit<CardProps, "waiting"> & { now: string; fixes?: FixesOf },
) {
  const { card, title, hold, now } = props;
  const { id, thingsToFix = 0, fileErrors = 0 } = card;
  return (
    <Section
      title={title}
      level={3}
      look="thing"
      before={<Tile icon="factory" tint={tintOf(id)} />}
      to={placeOf(id, "tasks")}
      under={<Repositories card={card} />}
      action={
        <div {...hold}>
          <ButtonLink
            size="small"
            text="Open factory"
            to={placeOf(id, "tasks")}
          />
        </div>
      }
      foot={<LastTask card={card} now={now} />}
      {...(fileErrors > 0 ? { footLook: "sentence" as const } : {})}
    >
      <div {...hold}>
        <Stack gap="small">
          {thingsToFix > 0 && (
            <Banner
              tone="fix"
              text="Can't run on this machine yet"
              detail={`${howMany(thingsToFix, "thing", "things")} to fix`}
              to={placeOf(id, "blueprint")}
            />
          )}
          {thingsToFix > 0 && props.fixes?.(id)}
          {fileErrors > 0 && (
            <Banner
              tone="fail"
              text="Files don't validate"
              detail={howMany(fileErrors, "error", "errors")}
              to={placeOf(id, "blueprint")}
              link="View errors"
            />
          )}
        </Stack>
      </div>
    </Section>
  );
}

function Problems(props: {
  readonly problems: DashboardData["problems"];
  readonly titleOf: (problem: { id: string; name: string }) => string;
}): ReactNode {
  const { problems, titleOf } = props;
  const names = problems.map(titleOf);
  return (
    <Disclosure
      title={`${howMany(problems.length, "factory", "factories")} can't be shown`}
      beside={names.join(", ")}
    >
      {problems.map(({ id, message }, at) => (
        <Text key={id} text={`${names[at]}: ${message}`} />
      ))}
    </Disclosure>
  );
}

type FixesOf = ((factory: string) => ReactNode) | undefined;

const isStopped = ({ thingsToFix = 0, fileErrors = 0 }: CardData) =>
  thingsToFix > 0 || fileErrors > 0;

export function FactoryCards(props: {
  readonly data: DashboardData;
  /** For what a reader can press here: no row over it comes or goes meanwhile. */
  readonly hold: Hold;
  /** What a factory lacks to run here, row by row, under the line that counts it. */
  readonly fixes?: FixesOf;
  /** What stands under the numbers of a factory that can work: what plugins say of it. */
  readonly under?: (factory: string) => ReactNode;
}) {
  const { data, hold, under } = props;
  const { factories, problems, gates, held, now } = data;
  const all = [...factories, ...problems];
  /** Two checkouts of one factory have one name. */
  const titleOf = ({ id, name }: { id: string; name: string }) =>
    all.filter((other) => other.name === name).length > 1
      ? `${name} (${id})`
      : name;
  const waitingOf = (id: string): Waiting => ({
    held: held?.filter(({ factory }) => factory.id === id).length,
    // Tasks and not gates: one task may have several open.
    atOpenGate: new Set(
      gates
        .filter(({ factory }) => factory.id === id)
        .map(({ taskId }) => taskId),
    ).size,
  });
  // One card to a row, in the order the server gives: a factory that something stops keeps its
  // place, and keeps it when it can work again.
  return (
    <Stack gap="snug">
      {factories.map((card) =>
        isStopped(card) ? (
          <StoppedCard
            key={card.id}
            card={card}
            title={titleOf(card)}
            hold={hold}
            now={now}
            fixes={props.fixes}
          />
        ) : (
          <WideCard
            key={card.id}
            card={card}
            title={titleOf(card)}
            hold={hold}
            waiting={waitingOf(card.id)}
            under={under}
          />
        ),
      )}
      {problems.length > 0 && (
        <div {...hold}>
          <Problems problems={problems} titleOf={titleOf} />
        </div>
      )}
    </Stack>
  );
}
