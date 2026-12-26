/**
 * The three numbers of the last 30 days, written for every place that shows them: over all
 * factories in the Dashboard's top bar, and of one factory in the top bar of its pages and at the
 * end of its card. They are those of the Metrics page, and written as it writes them. What each is
 * stands here in a sentence; its whole definition is the server's. One request is made for all.
 */
import { useQuery } from "@tanstack/react-query";
import { aboutCost, boundedText } from "../data/cost.ts";
import {
  type HeadlineData,
  type HeadlinesData,
  headlinesQuery,
} from "../data/headlines.ts";
import { durationText, moneyOf, numberText } from "../kit/format.ts";
import { type TrendNumber, TrendNumbers } from "../kit/trend-number.tsx";
import { useServices } from "./services.ts";

const RANGE = "30d";

/** What is known of each before the server answers. */
const COST = {
  id: "mergedCost",
  label: "Cost per merged PR",
  short: "Cost per PR",
};
const SHIPPED = {
  id: "shipped",
  label: "Shipped",
  short: "Shipped",
  count: true,
};
const TIME = {
  id: "ttcMedian",
  label: "Median time to completion",
  short: "Median time",
};

/** The three with the same said of each: that they are not here yet, or cannot be known. */
const allThree = (
  same: Pick<TrendNumber, "value" | "none" | "about">,
): TrendNumber[] => [COST, SHIPPED, TIME].map((one) => ({ ...one, ...same }));

const LOADING = allThree({ value: undefined, about: "Loading" });
const NOT_AVAILABLE = allThree({
  value: "not available",
  none: true,
  about: "These numbers can't be read.",
});

/** A line with the first and the last value it has, in words. */
function lineOf(
  line: readonly (number | null)[],
  written: (value: number) => string,
): Pick<TrendNumber, "line" | "lineWords"> {
  const known = line.filter((value) => value !== null);
  const [first] = known;
  const last = known.at(-1);
  if (first === undefined || last === undefined) return {};
  return { line, lineWords: `from ${written(first)} to ${written(last)}` };
}

/** What each number is. */
const MEANS = {
  mergedCost: "Average agent cost of each PR merged in the last 30 days.",
  shipped: "PRs merged by the factory in the last 30 days.",
  ttcMedian:
    "Half of the tasks completed in the last 30 days took less time than this.",
};

/** The three numbers of one factory, or of all without `notRead` factories. */
function numbersOf(one: HeadlineData, notRead = 0): TrendNumber[] {
  const { shipped, mergedCost, medianMs, completed, days } = one;
  const { each, cost } = mergedCost;
  // Two sentences at the most: what is missing altogether is said before what is only too low.
  const about = (id: keyof typeof MEANS) =>
    notRead === 0 ? MEANS[id] : `${MEANS[id]} ${withoutWords(notRead)}`;
  const costText = boundedText(each === null ? null : moneyOf(each), cost);
  return [
    {
      ...COST,
      about:
        notRead === 0
          ? aboutCost(MEANS.mergedCost, each, cost)
          : about("mergedCost"),
      ...(costText === null
        ? { value: shipped === 0 ? "none merged" : "not recorded", none: true }
        : {
            value: costText,
            ...lineOf(
              days.map((day) => day.mergedCost),
              moneyOf,
            ),
          }),
    },
    {
      ...SHIPPED,
      about: about("shipped"),
      value: numberText(shipped),
      ...lineOf(
        days.map((day) => day.shipped),
        numberText,
      ),
    },
    {
      ...TIME,
      about: about("ttcMedian"),
      ...(medianMs === null
        ? {
            value: completed === 0 ? "none completed" : "not recorded",
            none: true,
          }
        : {
            value: durationText(medianMs),
            ...lineOf(
              days.map((day) => day.medianMs),
              durationText,
            ),
          }),
    },
  ];
}

/** A total that some factory is missing from says so. */
const withoutWords = (notRead: number) =>
  notRead === 1
    ? "1 factory isn't counted."
    : `${numberText(notRead)} factories aren't counted.`;

/** The numbers `pick` takes from the server's answer. */
function useNumbers(
  pick: (data: HeadlinesData) => TrendNumber[] | null | undefined,
): readonly TrendNumber[] {
  const { ask } = useServices();
  const { data, isError } = useQuery(headlinesQuery(ask));
  if (data !== undefined) return pick(data) ?? NOT_AVAILABLE;
  return isError ? NOT_AVAILABLE : LOADING;
}

/** Over all factories together, in a bar. */
export function TotalNumbers() {
  const numbers = useNumbers(
    ({ total, notRead }) => total && numbersOf(total, notRead),
  );
  return (
    <TrendNumbers
      label="The last 30 days"
      look="bar"
      range={RANGE}
      numbers={numbers}
    />
  );
}

/** Of one factory. */
export function FactoryNumbers(props: {
  readonly factory: string;
  /** On a line of its card, or in the top bar of its pages. */
  readonly look: "line" | "slim";
}) {
  const { factory, look } = props;
  const numbers = useNumbers(({ factories }) => {
    const one = factories.find(({ id }) => id === factory);
    if (one === undefined) return undefined;
    // The bar draws no line along the floor where nothing finished.
    const flat = look === "slim" && one.completed === 0;
    return numbersOf(flat ? { ...one, days: [] } : one);
  });
  return (
    <TrendNumbers
      label="The last 30 days of this factory"
      look={look}
      range={RANGE}
      numbers={numbers}
    />
  );
}
