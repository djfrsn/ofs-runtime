/**
 * The root of the page: the services, the theme, the header and the view the address names.
 * The document title carries what needs a person while it is above zero
 * ("(3) Overview · ofs control room"), so a window in the background still says so; a view may
 * give its own title in place of its name (`useDocumentTitle`).
 */
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { inboxCountSchema } from "./data/schemas.ts";
import {
  type Services,
  ServicesProvider,
  useFeedState,
  useResource,
} from "./data/services.tsx";
import { Header, PRODUCT } from "./shell/header.tsx";
import { NotFound } from "./shell/placeholders.tsx";
import { parseRoute, type Route, viewTitle } from "./shell/routes.ts";
import { TitleProvider } from "./shell/title.tsx";
import {
  applyTheme,
  BUILT_IN_LIST,
  type ThemeId,
  type ThemeList,
  type ThemeStore,
} from "./theme/themes.ts";
import { FactoryView } from "./views/factory/factory-view.tsx";
import { ImproveView } from "./views/improve/improve-view.tsx";
import { InboxView } from "./views/inbox/inbox-view.tsx";
import { KitPage } from "./views/kit/kit-page.tsx";
import { MeasureView } from "./views/measure/measure-view.tsx";
import { NumbersView } from "./views/numbers/numbers-view.tsx";
import { OverviewView } from "./views/overview/overview-view.tsx";
import { TaskView } from "./views/task/task-view.tsx";
import { TasksView } from "./views/tasks/tasks-view.tsx";

/** The current route, following the address. */
function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

function useTheme(
  initial: ThemeId,
  store: ThemeStore,
): readonly [ThemeId, (theme: ThemeId) => void] {
  const [theme, setTheme] = useState(initial);
  useEffect(() => applyTheme(document.documentElement, theme), [theme]);
  const choose = useCallback(
    (next: ThemeId) => {
      store.write(next);
      setTheme(next);
    },
    [store],
  );
  return [theme, choose];
}

function ViewFor(props: { readonly route: Route }) {
  const { route } = props;
  switch (route.view) {
    case "overview":
      return <OverviewView />;
    case "kit":
      return <KitPage />;
    case "tasks":
      return <TasksView route={route} />;
    case "task":
      return <TaskView route={route} />;
    case "inbox":
      return <InboxView route={route} />;
    case "factory":
      return <FactoryView route={route} />;
    case "numbers":
      return <NumbersView route={route} />;
    case "measure":
      return <MeasureView route={route} />;
    case "improve":
      return <ImproveView route={route} />;
    case null:
      return <NotFound path={route.path} />;
  }
}

function Page(props: {
  readonly themes: ThemeList;
  readonly theme: ThemeId;
  readonly onTheme: (theme: ThemeId) => void;
}) {
  const route = useRoute();
  const feed = useFeedState();
  const counts = useResource("/api/inbox/count", inboxCountSchema);
  const main = useRef<HTMLElement>(null);
  const ready = counts.kind === "ready" ? counts.data : null;
  const needsYou = ready?.needsYou ?? 0;
  const [ownTitle, setOwnTitle] = useState<string | null>(null);
  const title = ownTitle ?? viewTitle(route.view);

  useEffect(() => {
    const prefix = needsYou > 0 ? `(${needsYou}) ` : "";
    document.title = `${prefix}${title} · ${PRODUCT}`;
  }, [needsYou, title]);

  // Another view, or another task or factory: back to the top, unless the address names an
  // event. A change of the query alone (a run opened in Measure, a stage on the Map, a filter)
  // leaves the page where the reader is.
  const place = useRef<string | null>(null);
  useEffect(() => {
    const next = JSON.stringify([route.view, route.id]);
    if (next === place.current) return;
    place.current = next;
    if (route.eventId === null) window.scrollTo({ top: 0 });
  }, [route.view, route.id, route.eventId]);

  // A new address: focus on the view for a keyboard or screen-reader user, unless something
  // already holds it. Not when the page opens: the first Tab of a page belongs to the skip link.
  const address = useRef<string | null>(null);
  useEffect(() => {
    const next = JSON.stringify([route.path, route.eventId]);
    const first = address.current === null;
    if (next === address.current) return;
    address.current = next;
    if (first) return;
    if (document.activeElement === document.body) {
      main.current?.focus({ preventScroll: true });
    }
  }, [route.path, route.eventId]);

  const skip = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    main.current?.focus();
  };

  return (
    <>
      <a
        href="#main"
        onClick={skip}
        className="sr-only focus:not-sr-only focus:absolute focus:top-sm focus:left-sm focus:z-20 focus:rounded-button focus:bg-surface focus:p-button"
      >
        Skip to content
      </a>
      <Header
        current={route.view}
        openGates={ready?.open ?? null}
        feed={feed}
        themes={props.themes}
        theme={props.theme}
        onTheme={props.onTheme}
      />
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className="mx-auto max-w-370 px-xl pt-lg pb-2xl outline-none max-lg:px-lg"
      >
        <TitleProvider onTitle={setOwnTitle}>
          <ViewFor route={route} />
        </TitleProvider>
      </main>
    </>
  );
}

export function App(props: {
  readonly services: Services;
  readonly initialTheme: ThemeId;
  readonly themeStore: ThemeStore;
  /** The themes the server offers (`/api/themes`); the built-in ones when not given. */
  readonly themes?: ThemeList;
}) {
  const [theme, setTheme] = useTheme(props.initialTheme, props.themeStore);
  return (
    <ServicesProvider services={props.services}>
      <Page
        themes={props.themes ?? BUILT_IN_LIST}
        theme={theme}
        onTheme={setTheme}
      />
    </ServicesProvider>
  );
}
