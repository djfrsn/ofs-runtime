/**
 * What the section "Done autonomously" says: what each number means, the kinds of what a person
 * did, how a number reads and what a day is called. What is counted, and as what, is the server's
 * (`src/numbers/hands.ts`); here it is only named.
 */
import type { KindRow } from "../../kit/autonomy.tsx";
import type { ChartDay } from "../../kit/day-chart.tsx";
import { numberText } from "../../kit/format.ts";
import type { DayData, NamedData } from "./reads.ts";

/** What each number means, in a sentence or two; the whole definition is in `docs/ui.md`. */
export const MEANS = {
  done: "The share of the tasks that ended which completed with nobody stepping in. A failed or a cancelled task counts against it.",
  needed:
    "Times a person had to step in because the factory was stuck, such as retrying a failed task or merging by hand.",
  minds:
    "Times you redirected work that was not stuck. They do not lower Done autonomously.",
  between:
    "How many tasks ended for each one that failed or needed you. Higher is better.",
  returned:
    "Finished tasks that a later QA cycle sent back. No record of these exists yet.",
};

/** Under so many tasks one more or less moves a share by points. */
export const FEW_TASKS = 30;
/** Up to so many acts, the line under their number names each. */
const FEW_ACTS = 3;

/** One row of a list of kinds, from the server's kinds it is made of. */
interface Kind {
  readonly id: string;
  readonly name: string;
  /** In a sentence, after a count: `2 retried`. */
  readonly short: string;
  readonly of: readonly string[];
  /** There only when it happened: the four before it are what the design lists. */
  readonly rare?: true;
}

export const NEEDED_KINDS: readonly Kind[] = [
  {
    id: "retried",
    name: "Retried a task",
    short: "retried",
    of: ["retried"],
  },
  {
    id: "limit",
    name: "Answered a limit",
    short: "answered at a limit",
    of: ["limit"],
  },
  {
    id: "merge",
    name: "Merged by hand",
    short: "merged by hand",
    of: ["merge"],
  },
  {
    id: "took",
    name: "Took the work over",
    short: "taken over",
    of: ["take", "push", "worktree"],
  },
  {
    id: "resolved",
    name: "Resolved a failed task",
    short: "resolved",
    of: ["resolved"],
    rare: true,
  },
  {
    id: "reopened",
    name: "Opened a finished task again",
    short: "opened again",
    of: ["reopened"],
    rare: true,
  },
  {
    id: "rerun",
    name: "Ran a check again",
    short: "checked again",
    of: ["rerun"],
    rare: true,
  },
  {
    id: "config",
    name: "Changed the settings",
    short: "with settings changed",
    of: ["config"],
    rare: true,
  },
];

export const MIND_KINDS: readonly Kind[] = [
  {
    id: "rework",
    name: "Sent back at a gate",
    short: "sent back at a gate",
    of: ["rework"],
  },
  { id: "cancelled", name: "Cancelled", short: "cancelled", of: ["cancelled"] },
  {
    id: "message",
    name: "Messaged a running worker",
    short: "messaged",
    of: ["message"],
  },
];

export interface Counted {
  readonly id: string;
  readonly name: string;
  readonly short: string;
  readonly count: number;
  readonly tasks: readonly string[];
}

/** The rows of a list, most first; those of one count keep the design's order. */
export function countedOf(
  kinds: readonly Kind[],
  from: readonly NamedData[],
): Counted[] {
  return kinds
    .map(({ id, name, short, of, rare = false }) => {
      const parts = from.filter((one) => of.includes(one.name));
      return {
        id,
        name,
        short,
        rare,
        count: parts.reduce((sum, { value }) => sum + (value ?? 0), 0),
        tasks: [...new Set(parts.flatMap(({ tasks }) => tasks))],
      };
    })
    .filter(({ rare, count }) => !rare || count > 0)
    .toSorted((a, b) => b.count - a.count);
}

const tasksText = (count: number) =>
  `${numberText(count)} ${count === 1 ? "task" : "tasks"}`;

export const timesText = (count: number) =>
  `${numberText(count)} ${count === 1 ? "time" : "times"}`;

export const perTask = (mean: number | null) =>
  mean === null ? "" : `${mean.toFixed(2)} per task`;

/** `0.15 per task`; and for a few, what each was: `1 retried · 1 merged by hand`. */
export function actsNote(
  count: number,
  mean: number | null,
  kinds: readonly Counted[],
): string {
  if (count > 0 && count <= FEW_ACTS && kinds.length > 0)
    return kinds
      .filter((kind) => kind.count > 0)
      .map((kind) => `${numberText(kind.count)} ${kind.short}`)
      .join(" · ");
  return perTask(mean);
}

/** What is said over the numbers of a few tasks: how many, and how far one of them moves a share. */
export function fewWords(tasks: number, range: string) {
  const when =
    range === "today" || range === "all time" ? range : `in the ${range}`;
  const points = Math.round(100 / tasks);
  return {
    lead: `${tasksText(tasks)} ended ${when === "all time" ? "in all" : when}.`,
    text: `Too few for these shares to mean much: one task moves Done autonomously by ${points} points.`,
  };
}

/** What stands in the place of the kinds when nobody was needed. */
export function nobodyWords(tasks: number, failed: number, range: string) {
  const title =
    range === "today"
      ? "It didn’t need you today"
      : range === "all time"
        ? "It has never needed you"
        : `It didn’t need you in the ${range}`;
  const left =
    failed === 0
      ? ""
      : failed === 1
        ? " The 1 that failed was left as it was; retrying it would count here."
        : ` The ${numberText(failed)} that failed were left as they were; retrying one would count here.`;
  return { title, text: `${tasksText(tasks)} ended.${left}` };
}

/** How far a count is from the one before, at the end of its row: `−5`, `+11`; nothing for none. */
export function farText(count: number, before: number): string {
  if (count === before) return "";
  return `${count > before ? "+" : "−"}${numberText(Math.abs(count - before))}`;
}

const dayWith = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", {
    ...options,
    timeZone: "UTC",
  });
  return (day: Date) => format.format(day).replaceAll(",", "");
};
const weekday = dayWith({ weekday: "short" });
const monthDay = dayWith({ month: "short", day: "numeric" });
const month = dayWith({ month: "short", year: "numeric" });

const WEEK = 7;
const TWO_WEEKS = 14;
const TWO_MONTHS = 62;
const HALF_YEAR = 190;
const TWO_YEARS = 740;

/** What stands under a day of a chart of so many, or nothing: a chart of many names some. */
function tickOf(day: Date, days: number): string | undefined {
  if (days <= WEEK + 1) return `${weekday(day)} ${monthDay(day)}`;
  if (days <= TWO_WEEKS) return `${weekday(day)} ${day.getUTCDate()}`;
  const at = day.getUTCDate();
  if (days <= TWO_MONTHS)
    return day.getUTCDay() === 1 ? monthDay(day) : undefined;
  if (days <= HALF_YEAR)
    return at === 1 || at === TWO_WEEKS + 1 ? monthDay(day) : undefined;
  const every = days <= TWO_YEARS ? 3 : 12;
  return at === 1 && day.getUTCMonth() % every === 0 ? month(day) : undefined;
}

/**
 * The days of the chart, each with the same day of the period before beside it when it is
 * compared. A tick too close to an edge is left out: half of it would stand outside the chart.
 */
export function chartDays(
  days: readonly DayData[],
  before: readonly DayData[] | undefined,
): ChartDay[] {
  const edge = days.length > TWO_WEEKS ? days.length * 0.02 : 0;
  return days.map(({ day, tasks, hands = 0, cleanWeek = null }, at) => {
    const date = new Date(`${day}T00:00:00Z`);
    const inside = at >= edge && at < days.length - edge;
    const then = before?.[at];
    return {
      name: `${weekday(date)} ${monthDay(date)}${days.length > HALF_YEAR ? ` ${date.getUTCFullYear()}` : ""}`,
      tick: inside ? tickOf(date, days.length) : undefined,
      tasks,
      share: cleanWeek,
      needed: hands,
      ...(before !== undefined && {
        before:
          then === undefined || then.tasks === 0
            ? null
            : (then.cleanWeek ?? null),
      }),
    };
  });
}

/** The line under the chart's title: what the line is, and which days it leaves out. */
export function chartUnder(days: readonly DayData[], few: boolean): string {
  if (few)
    return `Shown faint while fewer than ${FEW_TASKS} tasks are in the range.`;
  const none = days.filter(({ tasks }) => tasks === 0).length;
  if (none === 0)
    return "The line is the share over the seven days up to each day.";
  return `Days with no tasks leave a gap in the line. ${numberText(none)} of these ${numberText(days.length)} days had none.`;
}

/** The end of each row: how many for each task, or how far from the period before. */
export const endOf = (
  counted: Counted,
  tasks: number,
  before: readonly Counted[] | undefined,
  few: boolean,
): KindRow["end"] => {
  if (before !== undefined)
    return farText(
      counted.count,
      before.find(({ id }) => id === counted.id)?.count ?? 0,
    );
  return few || counted.count === 0 || tasks === 0
    ? ""
    : (counted.count / tasks).toFixed(2);
};
