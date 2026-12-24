/**
 * The control room: the frame around every page (docs/design/language.md, "The frame"). It reads
 * and never changes the runtime; where a person would act it shows the command to run.
 */
import { CSPProvider } from "@base-ui/react/csp-provider";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  type RefObject,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { followLive, type LiveState } from "../data/live.ts";
import { markReading } from "../data/reading.ts";
import { queryClient } from "../data/reads.ts";
import { staleMarks } from "../data/stale.ts";
import { ToastProvider } from "../kit/toast.tsx";
import { BUILT_PAGES, type PageEntry } from "../pages/registry.ts";
import { pageAddress, readAddress } from "./address.ts";
import { PageCrash } from "./page-crash.tsx";
import { useGateNews } from "./gate-news.ts";
import { useOpenGroup, waitingInAll } from "./groups.ts";
import { useKnown } from "./known.ts";
import { LiveProvider } from "./live-words.tsx";
import { itemOf, written } from "./navigation.ts";
import { namedBy, PageArea, placed, titleOf, useGivenCrumbs } from "./page.tsx";
import { useRail } from "./rail.ts";
import {
  followInside,
  type Services,
  ServicesProvider,
  useServices,
} from "./services.ts";
import "./shell.css";
import { Sidebar } from "./sidebar.tsx";
import { TopBar } from "./top-bar.tsx";

/** How long a page that has just been opened may take to connect before it says that it has not. */
const CONNECTS_WITHIN_MS = 3000;

/**
 * Follows the server's stream for as long as the page is open: it says what to read again. The
 * state is undefined while a page that was just opened still connects.
 */
function useLive(): LiveState | undefined {
  const { openStream, now } = useServices();
  const client = useQueryClient();
  const [live, setLive] = useState<LiveState>();
  useEffect(() => {
    const late = setTimeout(
      () => setLive((known) => known ?? { kind: "never" }),
      CONNECTS_WITHIN_MS,
    );
    const marks = staleMarks(client);
    const stop = followLive({
      openStream,
      now,
      onState: setLive,
      onStale: marks.mark,
    });
    return () => {
      clearTimeout(late);
      stop();
      marks.stop();
    };
  }, [client, openStream, now]);
  return live;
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

/** How many gates wait, in any factory, stands first: a window in the background says it too. */
function useWindowTitle(
  waiting: number,
  page: string,
  factory: string | undefined,
): void {
  useEffect(() => {
    const names = [page, factory, "ofs control room"];
    const name = names.filter((one) => one !== undefined).join(" · ");
    document.title = waiting > 0 ? `(${written(waiting)}) ${name}` : name;
  }, [waiting, page, factory]);
}

function Frame({ pages }: { readonly pages: readonly PageEntry[] }) {
  const { addresses, openStorage, openSession } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const place = readAddress(address);
  const { data, failed, factory, all, groups, frame, viewed, ...known } =
    useKnown(place);
  const shown = placed(known.shown, pages, all[0]?.id);
  const [rail, turnRail] = useRail(openStorage);
  const area = useRef<HTMLElement>(null);
  // The page area says that it has the focus only to who asked for it there, by the skip link.
  const [skipped, setSkipped] = useState(false);
  const title = titleOf(shown);
  // The steps the page that is drawn gives for where the reader is; the last names the window.
  const [crumbs, setCrumbs] = useGivenCrumbs();
  const home = factory?.id ?? all[0]?.id;
  const [opened, turnGroup] = useOpenGroup(openSession, viewed?.id, home);

  const live = useLive();
  useLinks();
  useNewPage(area, address.replace(/[?#].*$/s, ""));
  useGateNews(data?.gates, factory?.id);
  useWindowTitle(waitingInAll(groups), namedBy(crumbs, title), viewed?.name);

  return (
    <div className="shell-window">
      <a
        className="shell-skip"
        href="#page"
        onClick={(event) => {
          // The address keeps no trace of it: a hash there is an old address.
          event.preventDefault();
          setSkipped(true);
          area.current?.focus();
        }}
      >
        Skip to the page
      </a>
      <Sidebar
        groups={groups}
        frame={frame}
        dashboard={home && pageAddress(home, "dashboard")}
        viewed={viewed?.id}
        current={shown.kind === "not-found" ? undefined : itemOf(place)}
        opened={opened}
        onGroup={turnGroup}
        rail={rail}
        onRail={turnRail}
      />
      <TopBar
        factory={viewed?.name}
        page={title}
        crumbs={crumbs}
        data={data}
        failed={failed}
        version={frame?.version}
        live={live}
      />
      <main
        id="page"
        ref={area}
        tabIndex={-1}
        className="shell-page"
        data-skipped={skipped ? "" : undefined}
        onBlur={(event) => {
          if (event.target === event.currentTarget) setSkipped(false);
        }}
      >
        <LiveProvider value={live}>
          <PageCrash at={address}>
            <PageArea shown={shown} pages={pages} onCrumbs={setCrumbs} />
          </PageCrash>
        </LiveProvider>
      </main>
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
  useEffect(() => markReading(client, document.documentElement), [client]);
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
