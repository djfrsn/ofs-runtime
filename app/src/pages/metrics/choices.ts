/**
 * What the reader chose on the Metrics page: the tab, the range, the automation and the worker the
 * numbers are narrowed to, whether they are compared, the split, and on a plugin's tab the number
 * whose tasks are listed. The address is where they are kept (`?range=30d&split=model`), so a reload and a link
 * keep them.
 */
import { useSyncExternalStore } from "react";
import { useServices } from "../../shell/services.ts";

/** `previous` is what the period before is called: `vs previous 90 days`. All time has none. */
export const RANGES = [
  { value: "today", label: "Today", previous: "yesterday" },
  { value: "7d", label: "Last 7 days", previous: "previous 7 days" },
  { value: "30d", label: "Last 30 days", previous: "previous 30 days" },
  { value: "90d", label: "Last 90 days", previous: "previous 90 days" },
  { value: "all", label: "All time", previous: "" },
] as const;

export const SPLITS = [
  { value: "none", label: "None", by: "" },
  { value: "worker", label: "Worker", by: "worker" },
  { value: "model", label: "Model", by: "model" },
  { value: "adapter", label: "Adapter", by: "adapter" },
] as const;

type RangeId = (typeof RANGES)[number]["value"];
export type SplitId = (typeof SPLITS)[number]["value"];

/** The design opens on the last 90 days, split by adapter. */
const FIRST_RANGE: RangeId = "90d";
const FIRST_SPLIT: SplitId = "adapter";

/** What the address says when the numbers are compared: `?compare=previous`. */
const COMPARED = "previous";

export interface Choices {
  /** The id of a tab; one that is not there is read as the first. */
  readonly tab: string;
  readonly range: RangeId;
  readonly split: SplitId;
  /** The name of an automation; empty for every task, however it was started. */
  readonly automation: string;
  /** The name of a worker; empty for the tasks of every worker. */
  readonly worker: string;
  /** Whether the numbers are compared with the period before. */
  readonly compare: boolean;
  /** On a plugin's tab: the measure whose tasks are listed; empty for none. */
  readonly measure: string;
  /** The worker, model or adapter they are of; empty for the tasks of every one. */
  readonly row: string;
}

/** Every task: what the numbers are narrowed by, taken away. */
export const UNNARROWED = { automation: "", worker: "" } as const;

/** What closes the list of the tasks behind a number. */
export const CLOSED = { measure: "", row: "" } as const;

/** Stands for the control room's own origin while an address is read. */
const HERE = "http://control-room.invalid";

/** What the search of an address chooses; a value it does not know is the first one. */
export function readChoices(search: string): Choices {
  const query = new URLSearchParams(search);
  const range = RANGES.find(({ value }) => value === query.get("range"));
  const split = SPLITS.find(({ value }) => value === query.get("split"));
  return {
    tab: query.get("tab") ?? "",
    range: range?.value ?? FIRST_RANGE,
    split: split?.value ?? FIRST_SPLIT,
    automation: query.get("automation") ?? "",
    worker: query.get("worker") ?? "",
    compare: query.get("compare") === COMPARED,
    measure: query.get("measure") ?? "",
    row: query.get("row") ?? "",
  };
}

/** The address with a choice changed, and what else it holds kept. A first value is left out. */
export function withChoice(address: string, change: Partial<Choices>): string {
  const { pathname, search } = new URL(address, HERE);
  const next = { ...readChoices(search), ...change };
  const query = new URLSearchParams(search);
  const put = (name: string, value: string, first: string) => {
    if (value === first) query.delete(name);
    else query.set(name, value);
  };
  put("tab", next.tab, "");
  put("range", next.range, FIRST_RANGE);
  put("split", next.split, FIRST_SPLIT);
  put("automation", next.automation, "");
  put("worker", next.worker, "");
  put("compare", next.compare ? COMPARED : "", "");
  put("measure", next.measure, "");
  put("row", next.row, "");
  return query.size === 0 ? pathname : `${pathname}?${query.toString()}`;
}

/** The choices of the address the reader is at, and the way to change one. */
export function useChoices() {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const { search } = new URL(address, HERE);
  const choices = readChoices(search);
  const set = (change: Partial<Choices>) => {
    const to = withChoice(address, change);
    if (to !== address) addresses.go(to);
  };
  return { ...choices, address, set };
}
