/**
 * Marks what was read as stale, by key: a factory and a kind of data. A query names the keys it
 * follows (`meta.follows`), whatever its own key is, so one that shows tasks of every factory and one
 * that shows a plugin's records are refreshed the same way.
 */
import type { Query, QueryClient } from "@tanstack/react-query";

/** What a change is of. */
type LiveKind =
  | "tasks"
  /** That a task ended, for what counts only those that did. */
  | "ends"
  | "gates"
  | "proposals"
  | "polls"
  /** What plugins handed the host for a factory: their views, their records, how they stand. */
  | "plugins"
  /** Its benchmark runs and the checks of its benchmark tasks, which have a store of their own. */
  | "bench"
  /** The branches its plan, and what landed of it, are read from. */
  | "plans"
  /** Which factories there are and what their files say: marked only with everything. */
  | "factories"
  | `task:${string}`
  /** The turn of a task that is running: its calls, which are in no event until it ends. */
  | `turn:${string}`
  | `plugin:${string}`;

/** `*` stands for every factory, or for every kind. */
export interface LiveKey {
  readonly factory: string;
  readonly kind: LiveKind | "*";
}

export const EVERYTHING: LiveKey = { factory: "*", kind: "*" };

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: {
      /** The changes that make this query stale. */
      readonly follows?: readonly LiveKey[];
    };
  }
}

const same = (a: string, b: string) => a === "*" || b === "*" || a === b;

const follows = (query: Query, changed: LiveKey) =>
  query.meta?.follows?.some(
    ({ factory, kind }) =>
      same(factory, changed.factory) && same(kind, changed.kind),
  ) === true;

/** Changes that come within this time are one refresh: a busy runner writes many events a second. */
const TOGETHER_MS = 150;

export interface StaleMarks {
  readonly mark: (keys: readonly LiveKey[]) => void;
  readonly stop: () => void;
}

export function staleMarks(client: QueryClient): StaleMarks {
  const waiting = new Map<string, LiveKey>();
  /** Queries that were being read when a change of theirs came: each is read once more after it. */
  let behind: ReadonlySet<Query> = new Set();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const later = () => {
    timer ??= setTimeout(refresh, TOGETHER_MS);
  };
  function refresh(): void {
    timer = undefined;
    const changed = [...waiting.values()];
    waiting.clear();
    const stale = client.getQueryCache().findAll({
      predicate: (query) =>
        behind.has(query) || changed.some((key) => follows(query, key)),
    });
    // An answer on its way may be from before the change. It is let through, because one that is
    // always asked for again never comes, and the query is marked after it.
    behind = new Set(stale.filter(({ state }) => state.fetchStatus !== "idle"));
    const now = new Set(stale.filter((query) => !behind.has(query)));
    void client.invalidateQueries({ predicate: (query) => now.has(query) });
    if (behind.size > 0) later();
  }

  return {
    mark: (keys) => {
      for (const key of keys) waiting.set(`${key.factory}/${key.kind}`, key);
      if (waiting.size > 0) later();
    },
    stop: () => {
      clearTimeout(timer);
      timer = undefined;
      waiting.clear();
      behind = new Set();
    },
  };
}
