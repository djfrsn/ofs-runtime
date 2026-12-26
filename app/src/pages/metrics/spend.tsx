/**
 * The Spend tab of Metrics, laid out as the design's board of it: what the agents' turns of the
 * range reported as their cost, for each day, by week and by model, with the scorers' turns apart.
 */
import { modelName } from "../../kit/model-name.ts";
import { aboutCost, boundedText } from "../../data/cost.ts";
import { moneyOf } from "../../kit/format.ts";
import { Grid } from "../../kit/layout.tsx";
import { MetricNote, MetricPair } from "../../kit/metric.tsx";
import { type AmountRow, AmountRows } from "../../kit/metric-money.tsx";
import { WeekPlot } from "../../kit/week-plot.tsx";
import { useShows } from "../../shell/experimental.ts";
import {
  type Headline,
  HeadlineCard,
  SpendCard,
  stateOf,
  type SpendShown,
  tasksPlace,
  tasksWords,
  weeksOf,
} from "./spend-parts.tsx";
import type { SpendData } from "./spend-reads.ts";
import {
  amountText,
  caveatOf,
  footnote,
  lengthOf,
  lookOf,
  namesVersion,
  reportedText,
  several,
  tickText,
} from "./spend-words.ts";

/** Whether a scorer's turn is in the sums: one that reported no cost is among what they leave out. */
const scorersCost = ({ scorers: { cost } }: SpendData) =>
  (cost.usd ?? 0) > 0 || (cost.estimatedUsd ?? 0) > 0 || cost.notReported > 0;

function headlines(data: SpendData, withScorers: boolean): Headline[] {
  const { spend, scorers, days, dailyUsd, previous } = data;
  const judged = scorers.tasks.length;
  const all: Headline[] = [
    {
      id: "spend",
      label: "Reported spend",
      about: aboutCost(
        "Reported cost of all agent work in this range, including unfinished tasks.",
        spend.usd,
        spend,
      ),
      value: reportedText(spend),
      compared: [spend.usd, previous?.spend.usd ?? null],
      caveat: caveatOf(spend),
      holds: ["shift", "caveat"],
    },
    {
      id: "dailyAverage",
      label: "Daily average",
      about: aboutCost(
        "Spend divided by the days in this range, including today.",
        dailyUsd,
        spend,
      ),
      value: boundedText(dailyUsd === null ? null : moneyOf(dailyUsd), spend),
      note:
        days === 0
          ? "No turn in this range"
          : `Over ${tasksWords(days, "day")}`,
    },
  ];
  if (withScorers)
    all.push({
      id: "scorerSpend",
      label: "Scorer spend",
      about: aboutCost(
        "The part of the spend used by scorers.",
        scorers.cost.usd,
        scorers.cost,
      ),
      value: reportedText(scorers.cost),
      note:
        judged === 0
          ? "No scorer judged a task in this range"
          : `Judges scoring ${tasksWords(judged)}`,
    });
  return all;
}

/** The colours of the rows, in the order the board gives them. */
const SERIES = [1, 3, 4, 2, 5];

/** Turns whose cost nobody told, beside the name of the model that took them. */
const silent = ({ notReported }: SpendData["byModel"][number]["cost"]) =>
  notReported === 0
    ? undefined
    : `${tasksWords(notReported, "turn")} reported no cost`;

/** Every model a turn ran on, with its amount; one that told no cost has its turns and no bar. */
function modelRows(data: SpendData): AmountRow[] {
  const most = Math.max(0, ...data.byModel.map(({ cost }) => lengthOf(cost)));
  return data.byModel.map(({ model, cost }, index) => {
    const none = cost.usd === null && cost.estimatedUsd === null;
    return {
      id: model ?? "",
      ...(model === null
        ? { name: "model not recorded" }
        : {
            name: modelName(model),
            known: model,
            mono: modelName(model) === model,
          }),
      aside: none ? undefined : silent(cost),
      under:
        model === null || namesVersion(model)
          ? undefined
          : "version not recorded",
      amount: none ? (silent(cost) ?? "no turn") : amountText(cost),
      share: most === 0 ? 0 : lengthOf(cost) / most,
      look: none ? "none" : lookOf(cost),
      series: none ? 0 : (SERIES[index % SERIES.length] ?? 1),
    };
  });
}

function reworkFoot(shown: SpendShown) {
  const { rework } = shown.data;
  if (rework.rounds === 0) return undefined;
  return {
    name: "Rework",
    words: `sent back ${several(rework.rounds)}×`,
    amount: amountText(rework.cost),
    to: tasksPlace(shown.factory, rework.tasks),
  };
}

export function SpendTab({ shown }: { readonly shown: SpendShown }) {
  const { data } = shown;
  const shows = useShows();
  // Switched off or not, a sum that holds a scorer's cost says so.
  const withScorers = shows("scorers") || scorersCost(data);
  const items = headlines(data, withScorers);
  const weeks = weeksOf(data, ({ spend, current }) => ({
    value: spend.usd,
    said: amountText(spend),
    running: current,
  }));
  return (
    <>
      <Grid columns={items.length} gap="medium">
        {items.map((item) => (
          <HeadlineCard key={item.id} item={item} shown={shown} />
        ))}
      </Grid>
      <MetricPair
        wide={
          <SpendCard
            own
            title="Spend by week"
            under="Reported cost, by the week each turn returned in"
            shown={shown}
            foot="The lighter bar is the current week, still in progress."
          >
            <WeekPlot
              title="Reported spend by week"
              kind="columns"
              weeks={weeks}
              valued="Reported spend"
              tick={tickText}
              state={stateOf(shown)}
              empty="No turn reported a cost in this range."
            />
          </SpendCard>
        }
        narrow={
          <SpendCard
            title="Spend by model"
            under={withScorers ? "Stages and scorers together" : "All stages"}
            shown={shown}
          >
            <AmountRows
              label="Spend by model"
              rows={modelRows(data)}
              foot={reworkFoot(shown)}
              empty="No turn returned in this range."
            />
          </SpendCard>
        }
      />
      <MetricNote text={footnote(data.spend)} />
    </>
  );
}
