/**
 * The three numbers of the last 30 days: over all factories in the top bar, and of each factory at
 * the end of its card where there are several. The server says them and what they count; they are
 * those of the Metrics page, and written as it writes them. One request is made for all of them.
 */
import { useQuery } from "@tanstack/react-query";
import { boundedText, isLowerBound } from "../../data/cost.ts";
import { durationText, moneyOf, numberText } from "../../kit/format.ts";
import { type TrendNumber, TrendNumbers } from "../../kit/trend-number.tsx";
import { useServices } from "../../shell/services.ts";
import {
  dashboardQuery,
  type HeadlineData,
  type HeadlinesData,
  headlinesQuery,
} from "./reads.ts";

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
  about: "The numbers of the last 30 days cannot be read.",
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

const LEAST =
  "Some of these turns reported no cost, so it is the least it can be.";

/** The three numbers of one factory, or of all; `also` is said of each with what it counts. */
function numbersOf(
  one: HeadlineData,
  definitions: HeadlinesData["definitions"],
  also = "",
): TrendNumber[] {
  const { shipped, mergedCost, medianMs, completed, days } = one;
  const { each, cost } = mergedCost;
  const about = (id: string, more = "") =>
    [definitions[id], more, definitions["headlineLine"], also]
      .filter((words) => words)
      .join("\n\n");
  const costText = boundedText(each === null ? null : moneyOf(each), cost);
  return [
    {
      ...COST,
      about: about("mergedCost", costText && isLowerBound(cost) ? LEAST : ""),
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
      about: about("merged"),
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
function withoutWords(notRead: number): string {
  if (notRead === 0) return "";
  return notRead === 1
    ? "1 factory cannot be read and is not counted."
    : `${numberText(notRead)} factories cannot be read and are not counted.`;
}

/**
 * The numbers `pick` takes from the server's answer. They are asked for once the page's own answer
 * is there, so they hold nothing up; that answer is the same one for every place that asks.
 */
function useNumbers(
  pick: (data: HeadlinesData) => TrendNumber[] | null | undefined,
): readonly TrendNumber[] {
  const { ask } = useServices();
  const page = useQuery(dashboardQuery(ask));
  const { data, isError } = useQuery(
    headlinesQuery(ask, page.data !== undefined),
  );
  if (data !== undefined) return pick(data) ?? NOT_AVAILABLE;
  return isError || page.isLoadingError ? NOT_AVAILABLE : LOADING;
}

/** Over all factories together, in the top bar. */
export function Top() {
  const numbers = useNumbers(
    ({ total, definitions, notRead }) =>
      total && numbersOf(total, definitions, withoutWords(notRead)),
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

/** Of one factory, on a line of its card. */
export function FactoryNumbers({ factory }: { readonly factory: string }) {
  const numbers = useNumbers(({ factories, definitions }) => {
    const one = factories.find(({ id }) => id === factory);
    return one && numbersOf(one, definitions);
  });
  return (
    <TrendNumbers
      label="The last 30 days of this factory"
      look="line"
      range={RANGE}
      numbers={numbers}
    />
  );
}
