/**
 * What the views read from: the server (a fetcher) and the event feed. Given to the tree once,
 * at the root, so a test gives a fake of each and nothing is mocked.
 */
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { z } from "zod";
import {
  type Fetched,
  type Fetcher,
  getParsed,
  getText,
  settle,
  type TextAnswer,
} from "./api.ts";
import type { LiveAppend } from "../../../src/ui/server/api-types.ts";
import {
  type FeedFilter,
  type FeedState,
  feedMatcher,
  type LiveFeed,
} from "./feed.ts";

export interface Services {
  readonly fetcher: Fetcher;
  readonly feed: LiveFeed;
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider(props: {
  readonly services: Services;
  readonly children: ReactNode;
}) {
  return (
    <ServicesContext.Provider value={props.services}>
      {props.children}
    </ServicesContext.Provider>
  );
}

function useServices(): Services {
  const services = useContext(ServicesContext);
  if (services === null) {
    throw new Error("A view was rendered outside ServicesProvider");
  }
  return services;
}

/** The feed's state, kept current. */
export function useFeedState(): FeedState {
  const { feed } = useServices();
  const [state, setState] = useState<FeedState>(feed.current);
  useEffect(() => {
    setState(feed.current);
    return feed.onState(setState);
  }, [feed]);
  return state;
}

/**
 * Requests a view makes when it chooses (a press, a further page), through the same server as
 * everything else. Each settles to a value, never a rejection: the answer, or the message to show.
 */
export interface OnDemand {
  /** GETs a path and parses its JSON with the schema. */
  json<T>(path: string, schema: z.ZodType<T>): Promise<Fetched<T>>;
  /** GETs a plain-text path, with its `X-Total-Size` and `X-Next-Offset`. */
  text(path: string): Promise<Fetched<TextAnswer>>;
}

/** The page's server, for requests on demand. The same object while the server is the same. */
export function useOnDemand(): OnDemand {
  const { fetcher } = useServices();
  return useMemo(
    () => ({
      json: <T,>(path: string, schema: z.ZodType<T>) =>
        settle(getParsed(fetcher, path, schema)),
      text: (path: string) => settle(getText(fetcher, path)),
    }),
    [fetcher],
  );
}

export type Resource<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "ready"; readonly data: T };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface ResourceOptions {
  /**
   * Whether the resource follows the event feed. `true` (the default): loaded again on new
   * events. `false`: loaded once for its path and never again (a further page of a list that
   * does not change, a definition).
   */
  readonly follow?: boolean;
  /** Which new events reload it; every event when there is none. See `FeedFilter`. */
  readonly filter?: FeedFilter;
  /**
   * Waits this long after the first event that reloads it, and reloads once for every event in
   * that time (the Map's live layer waited 250 ms). The first load never waits.
   */
  readonly debounceMs?: number;
  /**
   * Reads it again every this many milliseconds, besides the events. For what the server computes
   * from **its own clock** rather than from the log — the note on a gate, which goes stale while
   * nothing happens to the gate (`ofs gate note`, docs/ui.md) — and for the one reload an event
   * can lose, because a reload that arrives while a request is in flight is dropped and the next
   * read is what shows the change. Nothing is shown as loading for a re-read.
   */
  readonly refreshMs?: number;
  /**
   * Loads it again when a poll of this factory's triggers is recorded, which writes no event when
   * it starts no task. A poll announced while a request is in flight is not lost: the resource is
   * loaded once more after it.
   */
  readonly pollsOf?: string;
}

/**
 * A GET resource that follows the event feed: loaded once, then again on new events (every new
 * event unless `options` narrow it). A reload that fails keeps what is shown (a failed request is
 * no reason to show nothing); a first load that fails shows why.
 */
export function useResource<T>(
  path: string,
  schema: z.ZodType<T>,
  options: ResourceOptions = {},
): Resource<T> {
  const { fetcher, feed } = useServices();
  const [resource, setResource] = useState<Resource<T>>({ kind: "loading" });
  const follow = options.follow ?? true;
  const debounceMs = options.debounceMs ?? 0;
  const refreshMs = options.refreshMs ?? 0;
  const pollsOf = options.pollsOf;
  const taskId = options.filter?.taskId;
  const factoryId = options.filter?.factoryId;
  const typesKey = options.filter?.types?.join("\n");
  // Which events reload it, and how long it waits, are read when events come: a new filter (a
  // factory's id known once its report is in) neither reloads the resource nor shows it loading.
  const reloadOn = useRef({ matches: feedMatcher({}), debounceMs });
  useEffect(() => {
    reloadOn.current = {
      matches: feedMatcher({
        taskId,
        factoryId,
        types: typesKey?.split("\n"),
      }),
      debounceMs,
    };
  }, [taskId, factoryId, typesKey, debounceMs]);

  useEffect(() => {
    let active = true;
    let pending = false;
    let again = false;
    let shown = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      if (pending) return;
      pending = true;
      void getParsed(fetcher, path, schema)
        .then((data) => {
          if (!active) return;
          shown = true;
          setResource({ kind: "ready", data });
        })
        .catch((error: unknown) => {
          if (!active || shown) return;
          setResource({ kind: "failed", message: messageOf(error) });
        })
        .finally(() => {
          pending = false;
          if (!active || !again) return;
          again = false;
          load();
        });
    };
    const onPolls = (polled: string | null) => {
      if (polled !== null && polled !== pollsOf) return;
      again = pending;
      load();
    };
    const onEvents = (messages: readonly LiveAppend[]) => {
      const { matches, debounceMs: wait } = reloadOn.current;
      if (!matches(messages)) return;
      if (wait <= 0) {
        load();
        return;
      }
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        load();
      }, wait);
    };
    setResource({ kind: "loading" });
    load();
    const unsubscribe = follow ? feed.onAppend(onEvents) : () => undefined;
    const unsubscribePolls =
      pollsOf === undefined ? () => undefined : feed.onPolls(onPolls);
    // Besides the events: what the server computes from its own clock goes on changing while the
    // log does not (`refreshMs`).
    const repeat = refreshMs > 0 ? setInterval(load, refreshMs) : null;
    return () => {
      active = false;
      unsubscribe();
      unsubscribePolls();
      if (timer !== null) clearTimeout(timer);
      if (repeat !== null) clearInterval(repeat);
    };
  }, [fetcher, feed, path, schema, follow, refreshMs, pollsOf]);

  return resource;
}
