/**
 * The first section of the Reliability tab: how many of the tasks were done autonomously, how often
 * a person was needed and for what, and how often one steered, which is counted apart and weigh on
 * nothing. The words are in `autonomy-words.ts`, the numbers are the server's.
 */
import {
  AutonomyCard,
  AutonomyCards,
  AutonomyTile,
  AutonomyTiles,
  AutonomyWords,
  FewNote,
  KindRows,
  type Moved,
  NobodyNeeded,
} from "../../kit/autonomy.tsx";
import { DayChart } from "../../kit/day-chart.tsx";
import { numberText } from "../../kit/format.ts";
import { NotBuiltWords } from "../../kit/metric.tsx";
import {
  actsNote,
  chartDays,
  chartUnder,
  type Counted,
  countedOf,
  endOf,
  FEW_TASKS,
  fewWords,
  MEANS,
  MIND_KINDS,
  NEEDED_KINDS,
  nobodyWords,
  perTask,
  timesText,
} from "./autonomy-words.ts";
import { RANGES, withChoice } from "./choices.ts";
import { type Shown, tasksPlace } from "./parts.tsx";
import type { GroupData } from "./reads.ts";
import { shiftOf, written } from "./words.ts";

/** What the section is drawn from: the numbers, and those before when they are compared. */
interface Section {
  readonly shown: Shown;
  readonly now: GroupData;
  /** Not given without a comparison. */
  readonly before: GroupData | undefined;
  readonly few: boolean;
}

/** How far a value is from the one before, for a tile; nothing where nothing moved. */
function movedOf(
  value: number | null,
  before: number | null,
  better: "up" | "down",
  write: (by: number) => string,
): Moved | undefined {
  if (value === null || before === null) return undefined;
  const text = write(Math.abs(value - before));
  if (Number.parseFloat(text) === 0) return undefined;
  const went = value > before ? "up" : "down";
  return { text, went, good: went === better };
}

const oneDecimal = (value: number) => value.toFixed(1);

/** The number the others explain. */
function DoneTile({ now, before, few, shown }: Section) {
  const { share, of } = now.clean;
  const failed = now.failed.value ?? 0;
  const left =
    now.hands?.count.value === 0 && failed > 0 && before === undefined;
  const note = [
    `${numberText(share.tasks.length)} of ${numberText(of)} ${of === 1 ? "task" : "tasks"} that ended`,
    ...(left
      ? [
          `${numberText(failed)} failed and ${failed === 1 ? "was" : "were"} left`,
        ]
      : []),
    ...(before === undefined
      ? []
      : [
          `was ${written("share", before.clean.share.value) ?? "not recorded"}`,
        ]),
  ].join(" · ");
  const shift =
    before === undefined
      ? undefined
      : shiftOf(
          { unit: "share", better: "up" },
          share.value,
          before.clean.share.value,
          shown.previous,
        );
  return (
    <AutonomyTile
      label="Done autonomously"
      about={{ text: MEANS.done }}
      look="lead"
      value={written("share", share.value)}
      note={note}
      quiet={few}
      moved={
        shift?.went === undefined
          ? undefined
          : { text: shift.text, went: shift.went, good: shift.tone === "good" }
      }
      state={stateOf(shown)}
    />
  );
}

const stateOf = ({ loading }: Shown) =>
  loading ? ({ kind: "loading" } as const) : ({ kind: "ready" } as const);

/** The value of a count; `null` where the server does not say it. */
const countOf = (acts: GroupData["hands"]) => acts?.count.value ?? null;

function NeededTile({ now, before, shown }: Section) {
  const count = countOf(now.hands);
  const was = countOf(before?.hands);
  const mean = now.hands?.mean ?? null;
  const note = () => {
    if (count === null) return "";
    if (was !== null)
      return [perTask(mean), `was ${numberText(was)}`]
        .filter((part) => part !== "")
        .join(" · ");
    return count === 0
      ? "No one had to step in"
      : actsNote(count, mean, countedOf(NEEDED_KINDS, now.handKinds ?? []));
  };
  return (
    <AutonomyTile
      label="Needed you"
      about={{ text: MEANS.needed }}
      value={written("count", count)}
      note={note()}
      moved={movedOf(count, was, "down", numberText)}
      state={stateOf(shown)}
    />
  );
}

function MindsTile({ now, before, shown }: Section) {
  const count = countOf(now.changesOfMind);
  const was = countOf(before?.changesOfMind);
  const mean = now.changesOfMind?.mean ?? null;
  const note = () => {
    if (count === null) return "";
    if (was !== null) return `was ${numberText(was)} · not compared`;
    return actsNote(count, mean, countedOf(MIND_KINDS, now.mindKinds ?? []));
  };
  return (
    <AutonomyTile
      label="You steered"
      about={{ text: MEANS.minds }}
      look="uncounted"
      value={written("count", count)}
      note={note()}
      state={stateOf(shown)}
    />
  );
}

function BetweenTile({ now, before, few, shown }: Section) {
  const between = now.workBetweenInterrupts;
  const mean = between?.mean.value ?? null;
  const was = before?.workBetweenInterrupts?.mean.value ?? null;
  const note = () => {
    if (between === undefined) return "";
    if (mean === null) return "It never needed you in this range";
    if (was !== null) return `tasks in between · was ${oneDecimal(was)}`;
    return few ? "tasks in between" : "tasks in between · higher is better";
  };
  // Without an interrupt there is nothing to divide by, which is not a number that is missing.
  const value = mean === null ? "None" : oneDecimal(mean);
  return (
    <AutonomyTile
      label="Mean work between interrupts"
      about={{ text: MEANS.between }}
      value={between === undefined ? null : value}
      note={note()}
      quiet={few && mean !== null}
      moved={movedOf(mean, was, "up", oneDecimal)}
      state={stateOf(shown)}
    />
  );
}

const CHART = "Done autonomously and times it needed you, by day";

function Chart({ shown, before, few }: Section) {
  const { data, loading } = shown;
  const days = data.days;
  if (!loading && days?.every(({ hands }) => hands !== undefined) !== true)
    return (
      <AutonomyCard title={CHART} under="A point for each day of the range">
        <AutonomyWords>
          This server does not say the numbers of each day.
        </AutonomyWords>
      </AutonomyCard>
    );
  const earlier = before === undefined ? undefined : data.previous?.days;
  const { previous } = shown;
  return (
    <AutonomyCard
      title={CHART}
      under={
        loading
          ? "A point for each day of the range"
          : chartUnder(days ?? [], few)
      }
    >
      <DayChart
        title={CHART}
        days={loading ? [] : chartDays(days ?? [], earlier)}
        faint={few}
        beforeName={
          earlier === undefined
            ? undefined
            : `${previous.charAt(0).toUpperCase()}${previous.slice(1)}`
        }
        loading={loading}
      />
    </AutonomyCard>
  );
}

/** The rows of a card of kinds. */
function rowsOf(
  counted: readonly Counted[],
  before: readonly Counted[] | undefined,
  { shown, now, few }: Section,
) {
  return counted.map((kind) => ({
    id: kind.id,
    name: kind.name,
    count: kind.count,
    to: tasksPlace(shown.factory, kind.tasks),
    end: endOf(kind, now.tasks, before, few),
  }));
}

const NOT_SAID = "This server does not say what each was.";

function NeededCard(section: Section) {
  const { shown, now, before, few } = section;
  const { loading } = shown;
  const count = now.hands?.count.value ?? 0;
  const kinds = now.handKinds;
  const title = "What it needed you for";
  const nobody = nobodyWords(now.tasks, now.failed.value ?? 0, shown.range);
  const under =
    loading || count === 0
      ? "Times a person stepped in because the factory was stuck"
      : before !== undefined
        ? `${timesText(count)} a person stepped in · change from the ${shown.previous} on the right`
        : `${timesText(count)} a person stepped in${few ? "" : " because the factory was stuck"}`;
  return (
    <AutonomyCard title={title} about={{ text: MEANS.needed }} under={under}>
      {!loading && kinds === undefined ? (
        <AutonomyWords>{NOT_SAID}</AutonomyWords>
      ) : !loading && count === 0 ? (
        <NobodyNeeded {...nobody} />
      ) : (
        <KindRows
          label={title}
          loading={loading}
          rows={rowsOf(
            countedOf(NEEDED_KINDS, kinds ?? []),
            before && countedOf(NEEDED_KINDS, before.handKinds ?? []),
            section,
          )}
        />
      )}
    </AutonomyCard>
  );
}

function MindsCard(section: Section) {
  const { shown, now, before, few } = section;
  const { loading } = shown;
  const count = now.changesOfMind?.count.value ?? 0;
  const kinds = now.mindKinds;
  const under =
    loading || kinds === undefined
      ? "Times you steered work that was not stuck"
      : `${timesText(count)} you steered work${few ? "" : " that was not stuck"}`;
  return (
    <AutonomyCard
      title="How you steered"
      about={{ text: MEANS.minds }}
      under={under}
      uncounted
    >
      {!loading && kinds === undefined ? (
        <AutonomyWords>{NOT_SAID}</AutonomyWords>
      ) : (
        <KindRows
          label="How you steered"
          loading={loading}
          rows={rowsOf(countedOf(MIND_KINDS, kinds ?? []), undefined, {
            ...section,
            // They are not compared, so their rows say nothing at their end.
            few: few || before !== undefined,
          })}
        />
      )}
    </AutonomyCard>
  );
}

/** Of the design, and nothing records it yet: it holds no number, and its link is off. */
const ReturnedCard = () => (
  <AutonomyCard
    title="Returned by QA"
    about={{ text: MEANS.returned }}
    under="Finished tasks a later QA cycle sent back. Apart from Done autonomously."
    value="–"
  >
    <AutonomyWords>
      <NotBuiltWords text="All in QA cycles" />
    </AutonomyWords>
  </AutonomyCard>
);

/** The next range to look at when this one holds too few tasks; none after all time. */
function moreOf(range: string, address: string) {
  const to = RANGES.find(
    ({ value }) => value === (range === "90d" ? "all" : "90d"),
  );
  if (range === "all" || to === undefined) return undefined;
  const label = to.label.toLowerCase();
  return {
    label: `Show ${to.value === "all" ? label : `the ${label}`}`,
    to: {
      kind: "inside" as const,
      path: withChoice(address, { range: to.value }),
    },
  };
}

function sectionOf(shown: Shown, compare: boolean): Section {
  const { data, loading } = shown;
  const known = compare && !loading && shown.previous !== "";
  return {
    shown,
    now: data.total,
    before: known ? data.previous?.total : undefined,
    few: !loading && data.total.tasks < FEW_TASKS,
  };
}

/** The numbers and the chart, under a note where too few tasks are behind them. */
export function Autonomy(props: {
  readonly shown: Shown;
  readonly compare: boolean;
  readonly address: string;
}) {
  const { shown, compare, address } = props;
  const section = sectionOf(shown, compare);
  return (
    <>
      {section.few && (
        <FewNote
          {...fewWords(section.now.tasks, shown.range)}
          more={moreOf(shown.data.range.kind, address)}
        />
      )}
      <AutonomyTiles>
        <DoneTile {...section} />
        <NeededTile {...section} />
        <MindsTile {...section} />
        <BetweenTile {...section} />
      </AutonomyTiles>
      <Chart {...section} />
    </>
  );
}

/** What a person did, by kind, and what QA sent back. */
export function AutonomyKinds(props: {
  readonly shown: Shown;
  readonly compare: boolean;
}) {
  const section = sectionOf(props.shown, props.compare);
  return (
    <AutonomyCards wide={<ReturnedCard />}>
      <NeededCard {...section} />
      <MindsCard {...section} />
    </AutonomyCards>
  );
}
