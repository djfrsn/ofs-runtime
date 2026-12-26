/** What the frame knows from the server, and what follows from it for the address it is at. */
import { useQuery } from "@tanstack/react-query";
import {
  type FrameData,
  factoryStatesQuery,
  frameQuery,
  type OverviewData,
  overviewQuery,
  proposalsQuery,
} from "../data/reads.ts";
import type { PageId, Place } from "./address.ts";
import { type Shows, useShows } from "./experimental.ts";
import { type FactoryGroup, groupsOf } from "./groups.ts";
import type { PluginPage } from "./navigation.ts";
import type { Shown } from "./page.tsx";
import { usePluginPages } from "../contributions/places.tsx";
import { useServices } from "./services.ts";
import type { FactoryName } from "./sidebar.tsx";
import { useStart } from "./start.ts";

/** Every factory of the overview, in its order; one that cannot be read is among them. */
const factoriesOf = ({
  factories,
  problems,
}: OverviewData): readonly FactoryName[] => [...factories, ...problems];

interface Known {
  /** Undefined until the server has answered. */
  readonly data: OverviewData | undefined;
  /** The server did not answer the last time it was asked. */
  readonly failed: boolean;
  readonly all: readonly FactoryName[];
  /** The factory of the address, once the server has said that there is one. */
  readonly factory: FactoryName | undefined;
}

/** What `/` shows until it has led on, and when it leads nowhere. */
function startShown(
  start: ReturnType<typeof useStart>,
  home: string | undefined,
): Shown {
  if (start === "nowhere") return { kind: "not-found", home };
  return { kind: start === "reading" ? "loading" : "unavailable" };
}

/** What there is to show at an address that names a factory. */
function shownIn(
  place: Exclude<Place, { kind: "start" }>,
  { data, all, factory }: Known,
  pluginPages: readonly PluginPage[],
  shows: Shows,
): Shown {
  const notFound: Shown = { kind: "not-found", home: all[0]?.id };
  if (place.kind === "unknown") return notFound;
  // Until the server has answered, the address is believed.
  if (data !== undefined && factory === undefined) return notFound;
  if (place.kind === "page")
    return shows(place.page)
      ? place
      : { kind: "switched-off", page: place.page, factory: place.factory };
  const view = pluginPages.find(({ id }) => id === place.view);
  return view === undefined
    ? notFound
    : { kind: "view", view, factory: place.factory };
}

/** The pages of the whole machine, although their address names a factory. */
const OF_MACHINE: ReadonlySet<PageId> = new Set(["dashboard", "all-tasks"]);

/**
 * The factory the reader is in: none on a page of the whole machine. The Inbox is of its factory,
 * as the Tasks page is.
 */
function viewedIn(place: Place, factory: FactoryName | undefined) {
  const machine = place.kind === "page" && OF_MACHINE.has(place.page);
  return machine ? undefined : factory;
}

export function useKnown(place: Place): Known & {
  /** A group of the sidebar for each factory; undefined until the server has answered. */
  readonly groups: readonly FactoryGroup[] | undefined;
  /** The version, who is here and the recent tasks; undefined until the server has said. */
  readonly frame: FrameData | undefined;
  readonly viewed: FactoryName | undefined;
  readonly shown: Shown;
} {
  const { ask, pluginPages: given } = useServices();
  const { data, isError: failed } = useQuery(overviewQuery(ask));
  const all = data === undefined ? [] : factoriesOf(data);
  const home = all[0]?.id;
  const named = place.kind === "start" ? undefined : place.factory;
  const factory = all.find(({ id }) => id === named);
  const start = useStart(place.kind === "start" ? place.hash : undefined, home);
  const shows = useShows();
  const { data: proposals } = useQuery({
    ...proposalsQuery(ask, factory?.id ?? ""),
    enabled: factory !== undefined && shows("improvement"),
  });
  const { data: frame } = useQuery(frameQuery(ask, data !== undefined));
  const { data: states } = useQuery(
    factoryStatesQuery(ask, data !== undefined),
  );
  // The pages plugins add to the factory of the address, with those the frame was started with.
  const added = usePluginPages(factory?.id);
  const pluginPages = [...given, ...added.pages];
  const viewed = viewedIn(place, factory);
  const groups =
    data &&
    groupsOf({
      data,
      states,
      viewed: factory?.id,
      proposals,
      pluginPages: given,
      added: factory && { factory: factory.id, pages: added.pages },
      shows,
    });
  const known = { data, failed, all, factory };
  const shown = (): Shown => {
    if (data === undefined && failed) return { kind: "unavailable" };
    if (data !== undefined && home === undefined) return { kind: "no-factory" };
    if (place.kind === "start") return startShown(start, home);
    // An address of a plugin's page is believed until the server has said which there are.
    if (place.kind === "view" && factory !== undefined && !added.known) {
      const started = given.some(({ id }) => id === place.view);
      if (!started) return { kind: "loading" };
    }
    return shownIn(place, known, pluginPages, shows);
  };
  return { ...known, groups, frame, viewed, shown: shown() };
}
