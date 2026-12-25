/** What the Spend and the Efficiency tabs share: what a card is drawn from, and a number on its card. */
import type { ReactNode } from "react";
import { boundedText } from "../../data/cost.ts";
import { InPlace } from "../../kit/data-state.tsx";
import { moneyOf } from "../../kit/format.ts";
import { type Caveat, Kpi, MetricCard } from "../../kit/metric.tsx";
import type { PlotWeek } from "../../kit/week-plot.tsx";
import { tasksPlace } from "./parts.tsx";
import type { CostData, SpendData } from "./spend-reads.ts";
import { several, weekName } from "./spend-words.ts";
import { shiftOf } from "./words.ts";

/** What a card of the two tabs is drawn from. */
export interface SpendShown {
  readonly factory: string;
  readonly data: SpendData;
  /** The range in words, in a sentence: `last 90 days`. */
  readonly range: string;
  /** What the period before is called: `previous 90 days`. Empty where there is none. */
  readonly previous: string;
  /** The answer is awaited: nothing of it is shown. */
  readonly loading: boolean;
}

export const tasksWords = (count: number, what = "task") =>
  `${several(count)} ${count === 1 ? what : `${what}s`}`;

/** `over 3 days · 66 tasks completed`: the days agents worked on, and what was completed. */
export function workedText(days: number, completed: number): string {
  const done = `${tasksWords(completed)} completed`;
  if (days > 0) return `over ${tasksWords(days, "day")} · ${done}`;
  // A task can be completed on a day after its last turn.
  return completed === 0
    ? "No turn in this range"
    : `No turn in this range · ${done}`;
}

/** One of the numbers a reader looks for first. */
export interface Headline {
  readonly id: string;
  readonly label: string;
  /** The ids of the server's definitions that say what it means. */
  readonly about: readonly string[];
  readonly value: string | null;
  /** The value and the one of the period before, to say how far apart they are. */
  readonly compared?: readonly [now: number | null, before: number | null];
  readonly note?: string | undefined;
  readonly caveat?: Caveat | undefined;
  /** The lines under the number that come with it, kept free while it loads. */
  readonly holds?: readonly ("shift" | "note" | "caveat")[];
}

/** The numbers of a tab, each on a card of its own. A falling cost is the better one. */
export function HeadlineCard(props: {
  readonly item: Headline;
  readonly shown: SpendShown;
}) {
  const { item, shown } = props;
  const { data, loading, previous } = shown;
  // Nothing is compared where there is no period before, or no number now.
  const compared =
    previous === "" ||
    data.previous === undefined ||
    item.compared?.[0] === null
      ? undefined
      : item.compared;
  const means = item.about
    .map((id) => data.definitions[id] ?? "")
    .filter((text) => text !== "")
    .join(" ");
  return (
    <Kpi
      label={item.label}
      detail={loading ? "" : means}
      value={item.value}
      shift={
        compared === undefined
          ? undefined
          : shiftOf(
              { unit: "count", better: "down" },
              compared[0],
              compared[1],
              previous,
            )
      }
      note={item.note}
      caveat={item.caveat}
      state={loading ? { kind: "loading" } : { kind: "ready" }}
      holds={item.holds ?? ["note"]}
    />
  );
}

/** A card whose body waits for the answer with the rest of the page. */
export function SpendCard(props: {
  readonly title: string;
  readonly under: string;
  readonly shown: SpendShown;
  readonly action?: ReactNode;
  readonly foot?: ReactNode;
  /** The body says itself that it loads, in the room it will take: it is drawn as it is. */
  readonly own?: boolean;
  readonly children: ReactNode;
}) {
  const { shown } = props;
  return (
    <MetricCard
      title={props.title}
      under={props.under}
      action={props.action}
      foot={props.foot}
    >
      {shown.loading && props.own !== true ? (
        <InPlace state={{ kind: "loading" }} empty="" />
      ) : (
        props.children
      )}
    </MetricCard>
  );
}

/** What a part of a card is told while the answer is awaited. */
export const stateOf = (shown: SpendShown) =>
  shown.loading ? ({ kind: "loading" } as const) : ({ kind: "ready" } as const);

/** An amount for each of some tasks as it is written, bounded by what their sum leaves out. */
export const eachText = (each: number | null, cost: CostData) =>
  boundedText(each === null ? null : moneyOf(each), cost);

/** The weeks of the answer as a plot takes them. */
export function weeksOf(
  data: SpendData,
  read: (week: SpendData["weeks"][number]) => Omit<PlotWeek, "name">,
): PlotWeek[] {
  return data.weeks.map((week) => ({
    name: weekName(week.from),
    ...read(week),
  }));
}

export { tasksPlace };
