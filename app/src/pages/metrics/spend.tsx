/**
 * The Spend tab of Metrics, laid out as the design's board of it: what the agents' turns of the
 * range reported as their cost, for each day, by week and by model, with the scorers' turns apart.
 */
import { Grid } from "../../kit/layout.tsx";
import { MetricNote, MetricPair } from "../../kit/metric.tsx";
import { type AmountRow, AmountRows } from "../../kit/metric-money.tsx";
import { WeekPlot } from "../../kit/week-plot.tsx";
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
  boundedText,
  caveatOf,
  footnote,
  lengthOf,
  lookOf,
  moneyOf,
  reportedText,
  several,
  tickText,
} from "./spend-words.ts";

function headlines(data: SpendData): Headline[] {
  const { spend, scorers, days, dailyUsd, previous } = data;
  const judged = scorers.tasks.length;
  return [
    {
      id: "spend",
      label: "Reported spend",
      about: ["spend"],
      value: reportedText(spend),
      compared: [spend.usd, previous?.spend.usd ?? null],
      caveat: caveatOf(spend),
      holds: ["shift", "caveat"],
    },
    {
      id: "dailyAverage",
      label: "Daily average",
      about: ["dailyAverage"],
      value: boundedText(dailyUsd === null ? null : moneyOf(dailyUsd), spend),
      note:
        days === 0
          ? "No turn in this range"
          : `Over ${tasksWords(days, "day")}`,
    },
    {
      id: "scorerSpend",
      label: "Scorer spend",
      about: ["scorerSpend"],
      value: reportedText(scorers.cost),
      note:
        judged === 0
          ? "No scorer judged a task in this range"
          : `Judges scoring ${tasksWords(judged)}`,
    },
  ];
}

/** The colours of the rows, in the order the board gives them. */
const SERIES = [1, 3, 4, 2, 5];

/** The models that have an amount, and one row for every turn that reported none. */
function modelRows(data: SpendData): AmountRow[] {
  const known = data.byModel.filter(
    ({ cost }) => cost.usd !== null || cost.estimatedUsd !== null,
  );
  const most = Math.max(0, ...known.map(({ cost }) => lengthOf(cost)));
  const rows: AmountRow[] = known.map(({ model, cost }, index) => ({
    id: model ?? "",
    name: model ?? "model not recorded",
    mono: model !== null,
    amount: amountText(cost),
    share: most === 0 ? 0 : lengthOf(cost) / most,
    look: lookOf(cost),
    series: SERIES[index % SERIES.length] ?? 1,
  }));
  const { notReported } = data.spend;
  if (notReported > 0)
    rows.push({
      id: "not reported",
      name: "Not reported",
      amount: tasksWords(notReported, "turn"),
      share: 0,
      look: "none",
      series: 0,
    });
  return rows;
}

function reworkFoot(shown: SpendShown) {
  const { rework } = shown.data;
  if (rework.rounds === 0) return undefined;
  return {
    name: "Rework",
    words: `${several(rework.rounds)} stage ${rework.rounds === 1 ? "visit" : "visits"} above one`,
    amount: amountText(rework.cost),
    to: tasksPlace(shown.factory, rework.tasks),
  };
}

export function SpendTab({ shown }: { readonly shown: SpendShown }) {
  const { data } = shown;
  const items = headlines(data);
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
            under="Stages and scorers together"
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
