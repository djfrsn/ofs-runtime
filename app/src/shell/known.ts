/** What the frame knows from the server, and what follows from it for the address it is at. */
import { useQuery } from "@tanstack/react-query";
import {
  type OverviewData,
  overviewQuery,
  proposalsQuery,
} from "../data/reads.ts";
import type { Place } from "./address.ts";
import {
  type NavigationItem,
  navigation,
  type PluginPage,
} from "./navigation.ts";
import type { Shown } from "./page.tsx";
import { useServices } from "./services.ts";
import { factoriesOf, type FactoryName } from "./sidebar.tsx";
import { useStart } from "./start.ts";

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
): Shown {
  const notFound: Shown = { kind: "not-found", home: all[0]?.id };
  if (place.kind === "unknown") return notFound;
  // Until the server has answered, the address is believed.
  if (data !== undefined && factory === undefined) return notFound;
  if (place.kind === "page") return place;
  const view = pluginPages.find(({ id }) => id === place.view);
  return view === undefined ? notFound : { kind: "view", view };
}

export function useKnown(place: Place): Known & {
  readonly items: readonly NavigationItem[];
  readonly shown: Shown;
} {
  const { ask, pluginPages } = useServices();
  const { data, isError: failed } = useQuery(overviewQuery(ask));
  const all = data === undefined ? [] : factoriesOf(data);
  const home = all[0]?.id;
  const named = place.kind === "start" ? undefined : place.factory;
  const factory = all.find(({ id }) => id === named);
  const start = useStart(place.kind === "start" ? place.hash : undefined, home);
  const { data: proposals } = useQuery({
    ...proposalsQuery(ask, factory?.id ?? ""),
    enabled: factory !== undefined,
  });
  const gates = data?.factories.find(({ id }) => id === named)?.openGates;
  const items = navigation({
    factory: data === undefined ? named : factory?.id,
    counts: { gates, proposals },
    pluginPages,
  });
  const known = { data, failed, all, factory };
  const shown = (): Shown => {
    if (data === undefined && failed) return { kind: "unavailable" };
    if (data !== undefined && home === undefined) return { kind: "no-factory" };
    if (place.kind === "start") return startShown(start, home);
    return shownIn(place, known, pluginPages);
  };
  return { ...known, items, shown: shown() };
}
