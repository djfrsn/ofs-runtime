/** One card for each factory, for each that cannot be shown, and for the one that is not there yet. */
import { Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { amountText, moneyText, numberText } from "../../kit/format.ts";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { type StateCount, StateCounts } from "../../kit/state-counts.tsx";
import { type State, StateMark } from "../../kit/state-mark.tsx";
import { Text } from "../../kit/text.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useColumns } from "./columns.ts";
import type { CardData, CostData, DashboardData } from "./reads.ts";
import type { Hold } from "./still.ts";

/**
 * A cost, and what kind of figure it is: one that leaves out turns whose cost nobody reported says
 * so, and an estimate is never shown as a reported cost.
 */
function costWords(cost: CostData, written: (usd: number) => string): string {
  const { usd, estimatedUsd, reported, estimated, notReported } = cost;
  if (reported + estimated + notReported === 0) return written(0);
  if (usd !== null)
    return estimated + notReported === 0
      ? written(usd)
      : `${written(usd)} in part`;
  if (estimatedUsd === null) return "not recorded";
  return notReported === 0
    ? `${written(estimatedUsd)} estimated`
    : `${written(estimatedUsd)} partial estimate`;
}

/** The currency stands once, at the first figure, so that the line fits a card. */
function costLine({ today, week }: CardData["cost"]): string {
  const first = costWords(today, moneyText);
  const second = costWords(
    week,
    first === "not recorded" ? moneyText : amountText,
  );
  return `Cost ${first} today, ${second} in 7 days`;
}

/** How many tasks of a factory are held, and how many have a gate that nobody answered yet. */
interface Waiting {
  readonly held: number;
  readonly atOpenGate: number;
}

/** What asks for a person first, then what is under way, then what is over: the end may be cut. */
const stateCounts = (
  { counts, openGates }: CardData,
  { held, atOpenGate }: Waiting,
): StateCount[] => [
  { tone: "bad", word: "failed", count: counts.failed },
  {
    tone: "warning",
    word: openGates === 1 ? "open gate" : "open gates",
    count: openGates,
  },
  { tone: "warning", word: "held", count: held },
  { tone: "pending", word: "running", count: counts.running },
  { tone: "pending", word: "retrying", count: counts.waiting_retry },
  // A task stays at its gate after the answer, until a runner takes it.
  {
    tone: "neutral",
    word: "at an answered gate",
    count: counts.waiting_gate - atOpenGate,
  },
  { tone: "neutral", word: "queued", count: counts.queued },
  { tone: "good", word: "done", count: counts.completed },
  { tone: "neutral", word: "cancelled", count: counts.cancelled },
];

const howMany = (count: number, one: string, more: string) =>
  `${count} ${count === 1 ? one : more}`;

/** A line that leads to the factory's Blueprint. */
const Finding = (props: {
  readonly state: State | "none";
  readonly words: string;
  readonly factory: string;
}) => (
  <Row gap="small">
    <StateMark state={props.state} />
    <Item size="fill">
      <Link
        text={props.words}
        to={{ kind: "inside", path: pageAddress(props.factory, "blueprint") }}
      />
    </Item>
  </Row>
);

/** Nothing when it can run, or when its files do not validate: then the line of the files says why. */
function MachineFinding({ card }: { readonly card: CardData }) {
  const { id, thingsToFix, fileErrors = 0 } = card;
  if (thingsToFix === undefined)
    return fileErrors > 0 ? null : (
      <Finding
        state="none"
        words="Whether it can run on this machine: not available"
        factory={id}
      />
    );
  if (thingsToFix === 0) return null;
  const things = howMany(thingsToFix, "thing", "things");
  return (
    <Finding
      state="warn"
      words={`Cannot run on this machine, ${things} to fix`}
      factory={id}
    />
  );
}

/** Nothing when its files validate. */
function FilesFinding({ card }: { readonly card: CardData }) {
  const { id, fileErrors } = card;
  if (fileErrors === undefined)
    return (
      <Finding
        state="none"
        words="Whether its files validate: not available"
        factory={id}
      />
    );
  if (fileErrors === 0) return null;
  const errors = howMany(fileErrors, "error", "errors");
  return (
    <Finding
      state="fail"
      words={`Files do not validate, ${errors}`}
      factory={id}
    />
  );
}

function FactoryCard(props: {
  readonly card: CardData;
  readonly title: string;
  readonly waiting: Waiting;
  readonly hold: Hold;
}) {
  const { card, title, waiting, hold } = props;
  const completed =
    card.completedWeek === undefined
      ? "Completed in 7 days: not available"
      : `${numberText(card.completedWeek)} completed in 7 days`;
  return (
    <Section title={title} level={3} compact>
      <Stack gap="small">
        <StateCounts counts={stateCounts(card, waiting)} empty="No task yet" />
        <Text text={completed} figures />
        <Text text={costLine(card.cost)} figures />
        <div {...hold}>
          <MachineFinding card={card} />
          <FilesFinding card={card} />
        </div>
      </Stack>
    </Section>
  );
}

export function FactoryCards(props: {
  readonly data: DashboardData;
  /** For what a reader can press here: no row over it comes or goes meanwhile. */
  readonly hold: Hold;
}) {
  const { data, hold } = props;
  const { factories, problems, gates, held = [] } = data;
  const columns = useColumns();
  const all = [...factories, ...problems];
  /** Two checkouts of one factory have one name. */
  const titleOf = ({ id, name }: { id: string; name: string }) =>
    all.filter((other) => other.name === name).length > 1
      ? `${name} (${id})`
      : name;
  const waitingOf = (id: string): Waiting => ({
    held: held.filter(({ factory }) => factory.id === id).length,
    // Tasks and not gates: one task may have several open.
    atOpenGate: new Set(
      gates
        .filter(({ factory }) => factory.id === id)
        .map(({ taskId }) => taskId),
    ).size,
  });
  return (
    <Grid columns={columns}>
      {factories.map((card) => (
        <Item key={card.id}>
          <FactoryCard
            card={card}
            title={titleOf(card)}
            waiting={waitingOf(card.id)}
            hold={hold}
          />
        </Item>
      ))}
      {problems.map((problem) => (
        <Item key={problem.id}>
          <Section
            title={titleOf(problem)}
            level={3}
            compact
            action={<StatusPill state="fail" word="Cannot be shown" />}
          >
            <Text text={problem.message} />
          </Section>
        </Item>
      ))}
      <Item>
        <Section title="Add a factory" level={3} compact>
          <Stack gap="small">
            <Text text="Register its folder. It appears here by itself." />
            <div {...hold}>
              <Command command="ofs register path/to/factory" />
            </div>
          </Stack>
        </Section>
      </Item>
    </Grid>
  );
}
