/**
 * Which gates are shown, and what the answered ones are narrowed by, read from the address and
 * written to it, so that a reload, a link and the way back all show the same list.
 */

/** The gates that wait, or those that were answered. */
export const TABS = ["open", "answered"] as const;

type Tab = (typeof TABS)[number];

/** Who answered, as the server groups them (`by` of `/api/inbox`); empty for anyone. */
export const BYS = ["person", "delegate", "script", "unrecorded"] as const;

export type By = (typeof BYS)[number];

/** Answered in the last so many days, or at any time. */
export const RANGES = ["7", "30", "90", "all"] as const;

export type Range = (typeof RANGES)[number];

export interface Filters {
  readonly tab: Tab;
  /** A gate's name; empty for all. */
  readonly gate: string;
  readonly by: By | "";
  /** `manual`, or `by:<automation>`; empty for anyone. */
  readonly started: string;
  readonly range: Range;
  /** The id of the gate whose form is shown in its card; empty for none. It narrows nothing. */
  readonly answer: string;
}

/** What waits comes first; the history reaches as far back as the design's list does. */
export const NO_FILTERS: Filters = {
  tab: "open",
  gate: "",
  by: "",
  started: "",
  range: "90",
  answer: "",
};

const STARTED = /^(?:manual|by:.+)$/;

/** A value the address has that names nothing is read as none, so the server is never asked for it. */
export function readFilters(search: string): Filters {
  const query = new URLSearchParams(search);
  const one = <T extends string>(all: readonly T[], name: string) =>
    all.find((value) => value === query.get(name));
  const started = query.get("started") ?? "";
  return {
    tab: one(TABS, "tab") ?? NO_FILTERS.tab,
    gate: query.get("gate") ?? "",
    by: one(BYS, "by") ?? "",
    started: STARTED.test(started) ? started : "",
    range: one(RANGES, "range") ?? NO_FILTERS.range,
    answer: query.get("answer") ?? "",
  };
}

/** The search part of the address with these filters: only what is set, in one order. */
export function filtersSearch(filters: Filters): string {
  const query = new URLSearchParams();
  if (filters.tab !== NO_FILTERS.tab) query.set("tab", filters.tab);
  if (filters.gate !== "") query.set("gate", filters.gate);
  if (filters.by !== "") query.set("by", filters.by);
  if (filters.started !== "") query.set("started", filters.started);
  if (filters.range !== NO_FILTERS.range) query.set("range", filters.range);
  if (filters.answer !== "") query.set("answer", filters.answer);
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}

/** Whether anything but the range narrows the answered gates. */
export const narrowed = ({ gate, by, started }: Filters) =>
  gate !== "" || by !== "" || started !== "";
