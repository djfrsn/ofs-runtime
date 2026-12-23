/**
 * What the reader chose on the Metrics page: the tab, the range and the split. The address is
 * where they are kept (`?range=30d&split=model`), so a reload and a link keep them.
 */
import { useSyncExternalStore } from "react";
import { useServices } from "../../shell/services.ts";

export const RANGES = [
  { value: "today", label: "Today", before: "the day before" },
  { value: "7d", label: "Last 7 days", before: "the 7 days before" },
  { value: "30d", label: "Last 30 days", before: "the 30 days before" },
  { value: "90d", label: "Last 90 days", before: "the 90 days before" },
  { value: "all", label: "All time", before: "" },
] as const;

export const SPLITS = [
  { value: "none", label: "No split", by: "" },
  { value: "worker", label: "By worker", by: "worker" },
  { value: "model", label: "By model", by: "model" },
  { value: "adapter", label: "By adapter", by: "adapter" },
] as const;

export type RangeId = (typeof RANGES)[number]["value"];
export type SplitId = (typeof SPLITS)[number]["value"];

/** The design opens on the last 90 days. */
export const FIRST_RANGE: RangeId = "90d";

export interface Choices {
  /** The id of a tab; one that is not there is read as the first. */
  readonly tab: string;
  readonly range: RangeId;
  readonly split: SplitId;
}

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
    split: split?.value ?? "none",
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
  put("split", next.split, "none");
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
