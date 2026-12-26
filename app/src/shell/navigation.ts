/**
 * The navigation: the pages of a factory, in the order the sidebar lists them under each one. The
 * runtime's own pages, among them the views of plugins that attach to `page`, by id
 * (docs/design/contributions.md). A page that is not built has no address: it is drawn where it will
 * be, off.
 */
import type { IconName } from "../kit/icon.tsx";
import {
  type PageId,
  pageAddress,
  type Place,
  viewAddress,
} from "./address.ts";
import type { Shows } from "./experimental.ts";

export interface NavigationItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  /** Undefined for a page that is not built yet. */
  readonly address: string | undefined;
  /** How many, and of what. Absent for an item that counts nothing. */
  readonly count?: ItemCount | undefined;
  /** The plugin a view is from. */
  readonly from?: string;
}

export interface ItemCount {
  readonly value: number;
  readonly label: string;
}

/** A plugin's view that attaches to `page`: one item, and one page of its own. */
export interface PluginPage {
  /** `<plugin>/<name>`, as its view has it. */
  readonly id: string;
  readonly title: string;
}

/** The highest count that is written out; one more is `99+`. */
const MOST_COUNTED = 99;

/** What says that an item is drawn and leads nowhere. */
export const NOT_BUILT = "Not built yet";

/** The name of each page that has an address: its heading, and the end of the top bar. */
export const OWN_PAGES: readonly {
  readonly id: PageId;
  readonly label: string;
}[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "inbox", label: "Inbox" },
  { id: "tasks", label: "Tasks" },
  { id: "all-tasks", label: "Tasks" },
  { id: "blueprint", label: "Blueprint" },
  { id: "workers", label: "Workers" },
  { id: "automations", label: "Automations" },
  { id: "metrics", label: "Metrics" },
  { id: "benchmarks", label: "Benchmarks" },
  { id: "scorers", label: "Scorers" },
  { id: "improvement", label: "Self-improvement" },
  { id: "definition", label: "Factory definition" },
  { id: "settings", label: "Factory settings" },
  { id: "new-task", label: "New task" },
];

export const nameOfPage = (page: PageId): string =>
  OWN_PAGES.find(({ id }) => id === page)?.label ?? page;

interface FactoryPage {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  /** The page it leads to; without one it is not built. */
  readonly page?: PageId;
}

/** The pages of a factory before the views of plugins, and those after them. */
const BEFORE_VIEWS: readonly FactoryPage[] = [
  { id: "new-task", label: "New task", icon: "new-task", page: "new-task" },
  { id: "tasks", label: "Tasks", icon: "tasks", page: "tasks" },
  { id: "blueprint", label: "Blueprint", icon: "blueprint", page: "blueprint" },
  { id: "workers", label: "Workers", icon: "workers", page: "workers" },
  {
    id: "automations",
    label: "Automations",
    icon: "automations",
    page: "automations",
  },
  { id: "scorers", label: "Scorers", icon: "scorers", page: "scorers" },
  {
    id: "improvement",
    label: "Self-improvement",
    icon: "improvement",
    page: "improvement",
  },
  {
    id: "benchmarks",
    label: "Benchmarks",
    icon: "benchmarks",
    page: "benchmarks",
  },
  { id: "metrics", label: "Metrics", icon: "metrics", page: "metrics" },
];

const AFTER_VIEWS: readonly FactoryPage[] = [
  {
    id: "definition",
    label: "Factory definition",
    icon: "definition",
    page: "definition",
  },
  {
    id: "settings",
    label: "Factory settings",
    icon: "settings",
    page: "settings",
  },
];

/** The proposals at Self-improvement; nothing is drawn for a count that is not known. */
const proposalCount = (value: number | undefined): ItemCount | undefined =>
  value === undefined
    ? undefined
    : {
        value,
        label: value === 1 ? "proposal to answer" : "proposals to answer",
      };

const byId = (a: PluginPage, b: PluginPage) => (a.id < b.id ? -1 : 1);

/** The pages of one factory, in the order of the sidebar. */
export function navigation(props: {
  readonly factory: string;
  /** Its proposals that await an answer. Undefined while it is not known. */
  readonly proposals: number | undefined;
  /** The views of plugins that attach to `page`. */
  readonly pluginPages: readonly PluginPage[];
  /** Whether a page is shown: an experimental one may be switched off. */
  readonly shows: Shows;
}): NavigationItem[] {
  const { factory, proposals, pluginPages, shows } = props;
  const drawn = ({ page }: FactoryPage) => page === undefined || shows(page);
  const own = ({ id, label, icon, page }: FactoryPage) => ({
    id,
    label,
    icon,
    address: page && pageAddress(factory, page),
    count: id === "improvement" ? proposalCount(proposals) : undefined,
  });
  return [
    ...BEFORE_VIEWS.filter(drawn).map(own),
    ...pluginPages.toSorted(byId).map(
      ({ id, title }): NavigationItem => ({
        id,
        label: title,
        icon: "view",
        address: viewAddress(factory, id),
        from: id.split("/")[0] ?? id,
      }),
    ),
    ...AFTER_VIEWS.filter(drawn).map(own),
  ];
}

/** The pages that have no item of their own, and the item each is under. */
const UNDER: ReadonlyMap<PageId, PageId> = new Map([
  ["inbox", "tasks"],
  ["all-tasks", "dashboard"],
]);

/** The id of the item a place is under. */
export function itemOf(place: Place): string | undefined {
  if (place.kind === "view") return place.view;
  if (place.kind !== "page") return undefined;
  return UNDER.get(place.page) ?? place.page;
}

/** A count as it is written: `99+` over 99. */
export const written = (value: number) =>
  value > MOST_COUNTED ? `${MOST_COUNTED}+` : String(value);
