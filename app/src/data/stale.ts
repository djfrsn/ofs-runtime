/**
 * Marks what was read as stale, by key: a factory and a kind of data. A query names the keys it
 * follows (`meta.follows`), whatever its own key is, so one that shows tasks of every factory and one
 * that shows a plugin's records are refreshed the same way.
 */
import type { Query, QueryClient } from "@tanstack/react-query";

/** What a change is of. */
type LiveKind =
  | "tasks"
  | "gates"
  | "proposals"
  | "polls"
  | `task:${string}`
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
  let timer: ReturnType<typeof setTimeout> | undefined;

  const later = () => {
    timer ??= setTimeout(refresh, TOGETHER_MS);
  };
  function refresh(): void {
    timer = undefined;
    const changed = [...waiting];
    waiting.clear();
    const reading = client
      .getQueryCache()
      .findAll({ predicate: (query) => query.state.fetchStatus !== "idle" });
    // An answer on its way may be from before the change. It is let through, because one that is
    // always asked for again never comes, and the change is marked after it.
    for (const [name, key] of changed)
      if (reading.some((query) => follows(query, key))) waiting.set(name, key);
    void client.invalidateQueries({
      predicate: (query) =>
        !reading.includes(query) &&
        changed.some(([, key]) => follows(query, key)),
    });
    if (waiting.size > 0) later();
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
    },
  };
}
