/** One card for each factory, for each that cannot be shown, and for the one that is not there yet. */
import { Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { Stat } from "../../kit/stat.tsx";
import { type State, StateMark } from "../../kit/state-mark.tsx";
import { StateWord, type Tone } from "../../kit/state-word.tsx";
import { Text } from "../../kit/text.tsx";
import { ValueView } from "../../kit/value.tsx";
import { pageAddress } from "../../shell/address.ts";
import type { CardData, CostData, DashboardData } from "./reads.ts";

const NOT_AVAILABLE = "Not available";

interface Figure {
  readonly value: number | null;
  readonly unit: string;
}

/**
 * A cost, and in its unit what kind of figure it is: one that leaves out turns whose cost nobody
 * reported says so, and an estimate is never shown as a reported cost.
 */
function costOf(cost: CostData): Figure {
  const { usd, estimatedUsd, reported, estimated, notReported } = cost;
  if (reported + estimated + notReported === 0)
    return { value: 0, unit: "USD" };
  if (usd === null)
    return {
      value: estimatedUsd,
      unit: notReported === 0 ? "USD, estimated" : "USD, partial estimate",
    };
  const whole = estimated + notReported === 0;
  return { value: usd, unit: whole ? "USD" : "USD, in part" };
}

/** A count of a state is told by the state's mark only where there is something to count. */
function Count(props: {
  readonly word: string;
  readonly tone: Tone;
  readonly count: number | undefined;
}) {
  const { word, tone, count } = props;
  return (
    <Stack gap="none">
      <StateWord tone={count ? tone : "neutral"} word={word} />
      <ValueView
        value={
          count === undefined
            ? { type: "text", text: NOT_AVAILABLE }
            : { type: "number", value: count }
        }
      />
    </Stack>
  );
}

function Counts(props: {
  readonly counts: CardData["counts"];
  readonly held: number | undefined;
}) {
  const { counts, held } = props;
  return (
    <Grid columns={4} gap="small">
      <Count word="Queued" tone="neutral" count={counts.queued} />
      <Count word="Running" tone="pending" count={counts.running} />
      <Count word="At a gate" tone="warning" count={counts.waiting_gate} />
      <Count word="Held" tone="warning" count={held} />
      <Count word="Retrying" tone="pending" count={counts.waiting_retry} />
      <Count word="Completed" tone="good" count={counts.completed} />
      <Count word="Failed" tone="bad" count={counts.failed} />
      <Count word="Cancelled" tone="neutral" count={counts.cancelled} />
    </Grid>
  );
}

interface Finding {
  readonly state: State | "none";
  readonly words: string;
}

const howMany = (count: number, one: string, more: string) =>
  `${count} ${count === 1 ? one : more}`;

function machineFinding(thingsToFix: number | undefined): Finding {
  if (thingsToFix === undefined)
    return {
      state: "none",
      words: "Whether it can run on this machine: not available",
    };
  if (thingsToFix === 0)
    return { state: "ok", words: "Can run on this machine" };
  const things = howMany(thingsToFix, "thing", "things");
  return {
    state: "warn",
    words: `Cannot run on this machine, ${things} to fix`,
  };
}

function filesFinding(fileErrors: number | undefined): Finding {
  if (fileErrors === undefined)
    return {
      state: "none",
      words: "Whether its files validate: not available",
    };
  if (fileErrors === 0) return { state: "ok", words: "Files validate" };
  const errors = howMany(fileErrors, "error", "errors");
  return { state: "fail", words: `Files do not validate, ${errors}` };
}

const FindingLine = (props: {
  readonly finding: Finding;
  readonly factory: string;
}) => (
  <Row gap="small">
    <StateMark state={props.finding.state} />
    <Link
      text={props.finding.words}
      to={{ kind: "inside", path: pageAddress(props.factory, "blueprint") }}
    />
  </Row>
);

function FactoryCard(props: {
  readonly card: CardData;
  readonly title: string;
  /** How many of its tasks are held, where the server says so. */
  readonly held: number | undefined;
}) {
  const { card, title, held } = props;
  const today = costOf(card.cost.today);
  const week = costOf(card.cost.week);
  return (
    <Section title={title} level={3}>
      <Stack>
        <Grid columns={2}>
          <Stat label="Open gates" value={card.openGates} />
          <Stat
            label="Completed in 7 days"
            value={card.completedWeek ?? null}
            empty={NOT_AVAILABLE}
          />
          <Stat label="Cost today" {...today} />
          <Stat label="Cost in 7 days" {...week} />
        </Grid>
        <Counts counts={card.counts} held={held} />
        {/* Both lines are always there, so a fault that comes or goes moves nothing. */}
        <Stack gap="none">
          <FindingLine
            finding={machineFinding(card.thingsToFix)}
            factory={card.id}
          />
          <FindingLine
            finding={filesFinding(card.fileErrors)}
            factory={card.id}
          />
        </Stack>
      </Stack>
    </Section>
  );
}

export function FactoryCards({ data }: { readonly data: DashboardData }) {
  const { factories, problems, held } = data;
  const all = [...factories, ...problems];
  /** Two checkouts of one factory have one name. */
  const titleOf = ({ id, name }: { id: string; name: string }) =>
    all.filter((other) => other.name === name).length > 1
      ? `${name} (${id})`
      : name;
  return (
    <Grid columns={2}>
      {factories.map((card) => (
        <Item key={card.id}>
          <FactoryCard
            card={card}
            title={titleOf(card)}
            held={held?.filter(({ factory }) => factory.id === card.id).length}
          />
        </Item>
      ))}
      {problems.map((problem) => (
        <Item key={problem.id}>
          <Section
            title={titleOf(problem)}
            level={3}
            action={<StatusPill state="fail" word="Cannot be shown" />}
          >
            <Text text={problem.message} />
          </Section>
        </Item>
      ))}
      <Item>
        <Section title="Add a factory" level={3}>
          <Stack gap="small">
            <Text text="Register its folder in your terminal. It appears here by itself." />
            <Command command="ofs register path/to/factory" />
          </Stack>
        </Section>
      </Item>
    </Grid>
  );
}
