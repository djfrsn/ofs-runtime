/**
 * The navigation: one list, from which the sidebar and the command list are drawn. The runtime's own
 * pages come first, then the views of plugins that attach to `page`, by id
 * (docs/design/contributions.md).
 */
import type { IconName } from "../kit/icon.tsx";
import {
  type PageId,
  pageAddress,
  type Place,
  viewAddress,
} from "./address.ts";

export interface NavigationItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  /** Undefined while there is no factory it could be a page of. */
  readonly address: string | undefined;
  /** What waits there: how many, and of what. Absent for an item that counts nothing. */
  readonly count?: ItemCount | undefined;
}

interface ItemCount {
  /** Undefined while it is not known, which is not the same as none. */
  readonly value: number | undefined;
  readonly label: string;
}

/** A plugin's view that attaches to `page`: one item, and one page of its own. */
export interface PluginPage {
  /** `<plugin>/<name>`, as its view has it. */
  readonly id: string;
  readonly title: string;
}

/** The highest count that is written out; one more is `99+`. */
export const MOST_COUNTED = 99;

interface OwnPage {
  readonly id: PageId;
  readonly label: string;
  /** Which of the counts stands beside it. */
  readonly counts?: keyof Counts;
}

interface Counts {
  /** Open gates of the factory. */
  readonly gates: number | undefined;
  /** Proposals of the factory that await an answer. */
  readonly proposals: number | undefined;
}

export const OWN_PAGES: readonly OwnPage[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "inbox", label: "Inbox", counts: "gates" },
  { id: "tasks", label: "Tasks" },
  { id: "blueprint", label: "Blueprint" },
  { id: "metrics", label: "Metrics" },
  { id: "benchmarks", label: "Benchmarks" },
  { id: "improvement", label: "Improvement", counts: "proposals" },
  { id: "settings", label: "Settings" },
  { id: "new-task", label: "New task" },
];

const COUNTED = {
  gates: ["open gate", "open gates"],
  proposals: ["proposal to answer", "proposals to answer"],
} satisfies Record<keyof Counts, readonly [one: string, more: string]>;

function countOf(kind: keyof Counts, counts: Counts): ItemCount {
  const value = counts[kind];
  const [one, more] = COUNTED[kind];
  return { value, label: value === 1 ? one : more };
}

const byId = (a: PluginPage, b: PluginPage) => (a.id < b.id ? -1 : 1);

export function navigation(props: {
  readonly factory: string | undefined;
  readonly counts: Counts;
  /** The views of plugins that attach to `page`. */
  readonly pluginPages: readonly PluginPage[];
}): NavigationItem[] {
  const { factory, counts, pluginPages } = props;
  return [
    ...OWN_PAGES.map(({ id, label, counts: kind }): NavigationItem => {
      const address = factory && pageAddress(factory, id);
      const count = kind && countOf(kind, counts);
      return { id, label, icon: id, address, count };
    }),
    ...pluginPages.toSorted(byId).map(
      ({ id, title }): NavigationItem => ({
        id,
        label: title,
        icon: "plugin",
        address: factory && viewAddress(factory, id),
      }),
    ),
  ];
}

/** The id of the item a place is under. */
export function itemOf(place: Place): string | undefined {
  if (place.kind === "page") return place.page;
  return place.kind === "view" ? place.view : undefined;
}

/** The words of an item where only its icon is seen: its label, and what waits there. */
export function wordsOf({ label, count }: NavigationItem): string {
  if (count?.value === undefined) return label;
  const { value } = count;
  const shown = value > MOST_COUNTED ? `${MOST_COUNTED}+` : value;
  return `${label}, ${shown} ${count.label}`;
}
