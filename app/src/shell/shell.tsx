/**
 * The control room: the frame around every page (docs/design/language.md, "The frame"). It reads
 * and never changes the runtime; where a person would act it shows the command to run.
 */
import { CSPProvider } from "@base-ui/react/csp-provider";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { followLive, type LiveState } from "../data/live.ts";
import { queryClient } from "../data/reads.ts";
import { staleMarks } from "../data/stale.ts";
import { type CommandGroup, CommandList } from "../kit/command-list.tsx";
import { ToastProvider } from "../kit/toast.tsx";
import { BUILT_PAGES, type PageEntry } from "../pages/registry.ts";
import {
  pageAddress,
  type Place,
  readAddress,
  viewAddress,
} from "./address.ts";
import { useGateNews } from "./gate-news.ts";
import { useKnown } from "./known.ts";
import { LiveProvider } from "./live-words.tsx";
import { itemOf, type NavigationItem } from "./navigation.ts";
import { PageArea, titleOf } from "./page.tsx";
import { useRail } from "./rail.ts";
import {
  followInside,
  type Services,
  ServicesProvider,
  useServices,
} from "./services.ts";
import "./shell.css";
import { type FactoryName, Sidebar } from "./sidebar.tsx";
import { TopBar } from "./top-bar.tsx";

/** Follows the server's stream for as long as the page is open. */
function useLive(): LiveState {
  const { openStream, now } = useServices();
  const client = useQueryClient();
  const [live, setLive] = useState<LiveState>({ kind: "never" });
  useEffect(() => {
    const marks = staleMarks(client);
    const stop = followLive({
      openStream,
      now,
      onState: setLive,
      onStale: marks.mark,
    });
    return () => {
      stop();
      marks.stop();
    };
  }, [client, openStream, now]);
  return live;
}

const WRITTEN_IN = "input, textarea, select, [role=dialog]";

/** `/` opens the search, but not where a person writes: there it is a letter. */
function useSearchKey(open: () => void): void {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const { key, target } = event;
      if (key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target instanceof Element && target.closest(WRITTEN_IN)) return;
      event.preventDefault();
      open();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, [open]);
}

/** A new page starts at its top, and has the focus when what had it is gone with the old one. */
function useNewPage(area: RefObject<HTMLElement | null>, path: string): void {
  const before = useRef(path);
  useEffect(() => {
    if (before.current === path) return;
    before.current = path;
    area.current?.scrollTo(0, 0);
    if (document.activeElement === document.body)
      area.current?.focus({ preventScroll: true });
  }, [area, path]);
}

/** Links to pages of the control room, wherever they are drawn, a toast among them. */
function useLinks(): void {
  const { addresses } = useServices();
  useEffect(() => {
    const follow = (event: MouseEvent) => followInside(event, addresses);
    document.addEventListener("click", follow);
    return () => document.removeEventListener("click", follow);
  }, [addresses]);
}

function useWindowTitle(page: string, factory: string | undefined): void {
  useEffect(() => {
    const names = [page, factory, "ofs control room"];
    document.title = names.filter((name) => name !== undefined).join(" · ");
  }, [page, factory]);
}

/** The same page of another factory. */
function sameIn(factory: string, place: Place): string {
  if (place.kind === "view") return viewAddress(factory, place.view);
  return pageAddress(factory, place.kind === "page" ? place.page : "dashboard");
}

/** What the search finds: the pages of the factory, and every factory. */
function searched(
  items: readonly NavigationItem[],
  factories: readonly FactoryName[],
): CommandGroup[] {
  const groups: CommandGroup[] = [
    {
      title: "Pages",
      choices: items.filter(({ address }) => address !== undefined),
    },
    {
      title: "Factories",
      choices: factories.map(({ id, name }) => ({
        id,
        label: name,
        icon: "factory",
      })),
    },
  ];
  return groups.filter(({ choices }) => choices.length > 0);
}

function Frame({ pages }: { readonly pages: readonly PageEntry[] }) {
  const { addresses, openStorage } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const place = readAddress(address);
  const { data, failed, factory, all, items, shown } = useKnown(place);
  const live = useLive();
  const [rail, turnRail] = useRail(openStorage);
  const [searching, setSearching] = useState(false);
  const search = useCallback(() => setSearching(true), []);
  const area = useRef<HTMLElement>(null);
  const title = titleOf(shown);

  useSearchKey(search);
  useLinks();
  useNewPage(area, address.replace(/[?#].*$/s, ""));
  useGateNews(data?.gates, factory?.id);
  useWindowTitle(title, factory?.name);

  const toFactory = (id: string) => addresses.go(sameIn(id, place));
  return (
    <div className="shell-window">
      <a
        className="shell-skip"
        href="#page"
        onClick={(event) => {
          // The address keeps no trace of it: a hash there is an old address.
          event.preventDefault();
          area.current?.focus();
        }}
      >
        Skip to the page
      </a>
      <Sidebar
        factory={factory}
        data={data}
        failed={failed}
        items={items}
        current={shown.kind === "not-found" ? undefined : itemOf(place)}
        rail={rail}
        onRail={turnRail}
        onFactory={toFactory}
        onSearch={search}
      />
      <TopBar
        factory={factory}
        page={title}
        data={data}
        failed={failed}
        live={live}
      />
      <main id="page" ref={area} tabIndex={-1} className="shell-page">
        <LiveProvider value={live}>
          <PageArea shown={shown} pages={pages} />
        </LiveProvider>
      </main>
      <CommandList
        open={searching}
        onOpenChange={setSearching}
        title="Search"
        placeholder="Go to a page or a factory"
        groups={searched(items, all)}
        onChoose={(id) => {
          const to = items.find((item) => item.id === id)?.address;
          if (to === undefined) toFactory(id);
          else addresses.go(to);
        }}
      />
    </div>
  );
}

export function Shell(props: {
  readonly services: Services;
  /** The pages that are built; the registry's, unless a test gives others. */
  readonly pages?: readonly PageEntry[];
}) {
  const { services, pages = BUILT_PAGES } = props;
  const [client] = useState(queryClient);
  return (
    <CSPProvider disableStyleElements>
      <QueryClientProvider client={client}>
        <ServicesProvider value={services}>
          <ToastProvider>
            <Frame pages={pages} />
          </ToastProvider>
        </ServicesProvider>
      </QueryClientProvider>
    </CSPProvider>
  );
}
