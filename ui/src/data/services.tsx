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
import type { FeedState, LiveFeed } from "./feed.ts";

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
}

/**
 * A GET resource that follows the event feed: loaded once, then again on every new event. A
 * reload that fails keeps what is shown (a failed request is no reason to show nothing); a first
 * load that fails shows why.
 */
export function useResource<T>(
  path: string,
  schema: z.ZodType<T>,
  options: ResourceOptions = {},
): Resource<T> {
  const { fetcher, feed } = useServices();
  const [resource, setResource] = useState<Resource<T>>({ kind: "loading" });
  const follow = options.follow ?? true;

  useEffect(() => {
    let active = true;
    let pending = false;
    let shown = false;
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
        });
    };
    setResource({ kind: "loading" });
    load();
    const unsubscribe = follow ? feed.onAppend(load) : () => undefined;
    return () => {
      active = false;
      unsubscribe();
    };
  }, [fetcher, feed, path, schema, follow]);

  return resource;
}
