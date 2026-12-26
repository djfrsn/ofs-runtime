/**
 * The control room: the frame around every page (docs/design/language.md, "The frame"). It reads
 * and never changes the runtime; where a person would act it shows the command to run.
 */
import { CSPProvider } from "@base-ui/react/csp-provider";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type FirstReads,
  firstReads,
  followLive,
  type LiveState,
} from "../data/live.ts";
import { listedName } from "../data/listed-tasks.ts";
import { markReading } from "../data/reading.ts";
import { queryClient } from "../data/reads.ts";
import { staleMarks } from "../data/stale.ts";
import { Reader } from "../kit/start-mark.tsx";
import { ToastProvider } from "../kit/toast.tsx";
import { BUILT_PAGES, type PageEntry } from "../pages/registry.ts";
import { pageAddress, type Place, readAddress } from "./address.ts";
import { PageCrash } from "./page-crash.tsx";
import { useGateNews } from "./gate-news.ts";
import { useOpenGroup } from "./groups.ts";
import { useKnown } from "./known.ts";
import { LiveProvider } from "./live-words.tsx";
import { itemOf } from "./navigation.ts";
import {
  namedBy,
  PageArea,
  placed,
  titleOf,
  useGivenCrumbs,
  useGivenTop,
} from "./page.tsx";
import { useRail } from "./rail.ts";
import { usePlaces } from "./scroll.ts";
import { useRunnerNews } from "./runner-news.ts";
import {
  followInside,
  type Services,
  ServicesProvider,
  useServices,
} from "./services.ts";
import "./shell.css";
import { ShortcutList } from "./shortcut-list.tsx";
import { useShortcuts } from "./shortcuts.ts";
import { Sidebar } from "./sidebar.tsx";
import { TopBar } from "./top-bar.tsx";
import { useWindowTitle } from "./window-title.ts";

/** How long a page that has just been opened may take to connect before it says that it has not. */
const CONNECTS_WITHIN_MS = 3000;

/**
 * Follows the server's stream for as long as the page is open: it says what to read again. The
 * state is undefined while a page that was just opened still connects.
 */
function useLive(reads: FirstReads): LiveState | undefined {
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
      reads,
      now,
      onState: setLive,
      onStale: marks.mark,
    });
    return () => {
      clearTimeout(late);
      stop();
      marks.stop();
    };
  }, [client, openStream, reads, now]);
  return live;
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

/** The task whose page the reader is at. */
const taskAt = (place: Place) =>
  place.kind === "page" ? place.task : undefined;

/** Tells the page who reads it, so that it calls them "You". */
const ReadBy = (props: {
  readonly frame: ReturnType<typeof useKnown>["frame"];
  readonly children: ReactNode;
}) => <Reader value={props.frame?.actor.name}>{props.children}</Reader>;

function Frame(props: {
  readonly pages: readonly PageEntry[];
  readonly reads: FirstReads;
}) {
  const { pages, reads } = props;
  const { addresses, openStorage, openSession } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const place = readAddress(address);
  const { data, failed, factory, all, groups, frame, viewed, ...known } =
    useKnown(place);
  const shown = placed(known.shown, pages, all[0]?.id);
  const path = address.replace(/[?#].*$/s, "");
  const [rail, turnRail] = useRail(openStorage, path);
  const area = useRef<HTMLElement>(null);
  // The page area says that it has the focus only to who asked for it there, by the skip link.
  const [skipped, setSkipped] = useState(false);
  // The steps the page that is drawn gives for where the reader is; the last names the window.
  const [crumbs, setCrumbs] = useGivenCrumbs();
  const client = useQueryClient();
  // The lists are looked through only until the page of the task says itself what it is called.
  const title = titleOf(shown, (task) =>
    crumbs.length > 0 ? undefined : listedName(client, task),
  );
  const [own, setTop] = useGivenTop();
  const home = factory?.id ?? all[0]?.id;
  const [opened, turnGroup] = useOpenGroup(openSession, viewed?.id, home);

  const dashboard = home && pageAddress(home, "dashboard");
  const [listed, setListed] = useState(false);

  const live = useLive(reads);
  useLinks();
  const keysFor = useShortcuts({
    area,
    groups,
    dashboard,
    viewed,
    onList: () => setListed(true),
  });
  usePlaces(area, addresses, path);
  useGateNews(data?.gates, factory?.id);
  useRunnerNews(data);
  useWindowTitle(data, namedBy(crumbs, title), viewed?.name);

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
        dashboard={dashboard}
        viewed={viewed?.id}
        current={shown.kind === "not-found" ? undefined : itemOf(place)}
        task={taskAt(place)}
        opened={opened}
        onGroup={turnGroup}
        rail={rail}
        onRail={turnRail}
        keysFor={keysFor}
      />
      <TopBar
        factory={viewed}
        ofTask={shown.kind === "page" && shown.task !== undefined}
        page={title}
        crumbs={crumbs}
        data={data}
        failed={failed}
        version={frame?.version}
        live={live}
        own={own}
      />
      <ReadBy frame={frame}>
        <div className="shell-room">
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
                <PageArea
                  shown={shown}
                  title={title}
                  pages={pages}
                  onCrumbs={setCrumbs}
                  onTop={setTop}
                />
              </PageCrash>
            </LiveProvider>
          </main>
        </div>
      </ReadBy>
      <ShortcutList open={listed} onOpen={setListed} />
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
  const [reads] = useState(firstReads);
  const held = useMemo(
    () => ({ ...services, ask: reads.held(services.ask) }),
    [services, reads],
  );
  useEffect(() => markReading(client, document.documentElement), [client]);
  return (
    <CSPProvider disableStyleElements>
      <QueryClientProvider client={client}>
        <ServicesProvider value={held}>
          <ToastProvider>
            <Frame pages={pages} reads={reads} />
          </ToastProvider>
        </ServicesProvider>
      </QueryClientProvider>
    </CSPProvider>
  );
}
