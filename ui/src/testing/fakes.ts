/**
 * Fakes for tests: a server that answers from a table of paths, and an event feed driven by
 * hand. They are what `Services` takes, so no module is mocked.
 */
import type { Fetcher } from "../data/api.ts";
import { type FeedHandlers, type FeedSource, LiveFeed } from "../data/feed.ts";
import type { Services } from "../data/services.tsx";
import type { ThemeId, ThemeStore } from "../theme/themes.ts";

/** One answer of the fake server: a body, a status, and the headers beside its content type. */
export interface FakeAnswer {
  readonly status: number;
  readonly body: string;
  /** `application/json` unless given. */
  readonly contentType?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export function json(value: unknown, status = 200): FakeAnswer {
  return { status, body: JSON.stringify(value) };
}

/** A plain-text answer, as the text routes give it, with headers such as `X-Total-Size`. */
export function text(
  body: string,
  headers: Readonly<Record<string, string>> = {},
  status = 200,
): FakeAnswer {
  return { status, body, contentType: "text/plain; charset=utf-8", headers };
}

/** A server that answers each path from the table (read on every request) and 404 otherwise. */
export function fakeFetcher(answers: Map<string, FakeAnswer>): Fetcher & {
  readonly asked: string[];
} {
  const asked: string[] = [];
  const fetcher = (path: string) => {
    asked.push(path);
    const answer =
      answers.get(path) ?? json({ error: `no route ${path}` }, 404);
    return Promise.resolve(
      new Response(answer.body, {
        status: answer.status,
        headers: {
          ...answer.headers,
          "Content-Type": answer.contentType ?? "application/json",
        },
      }),
    );
  };
  return Object.assign(fetcher, { asked });
}

/** A feed whose connection the test opens, fills and breaks by hand. */
export class FakeFeedSource {
  handlers: FeedHandlers | null = null;
  opened = 0;
  closed = 0;

  readonly source: FeedSource = (handlers) => {
    this.handlers = handlers;
    this.opened += 1;
    return () => {
      this.closed += 1;
    };
  };

  connection(): FeedHandlers {
    if (this.handlers === null) throw new Error("the feed was never opened");
    return this.handlers;
  }
}

export interface FakeServices {
  readonly services: Services;
  readonly source: FakeFeedSource;
  readonly fetcher: ReturnType<typeof fakeFetcher>;
}

export function fakeServices(answers: Map<string, FakeAnswer>): FakeServices {
  const source = new FakeFeedSource();
  const fetcher = fakeFetcher(answers);
  const feed = new LiveFeed(source.source, new Date("2026-03-08T12:00:00Z"));
  feed.start();
  return { services: { fetcher, feed }, source, fetcher };
}

/** A theme store in memory; `refuse` makes it throw as a private window's storage may. */
export class MemoryStorage {
  readonly values = new Map<string, string>();
  refuse = false;

  getItem(key: string): string | null {
    if (this.refuse) throw new Error("storage refused");
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.refuse) throw new Error("storage refused");
    this.values.set(key, value);
  }
}

export function memoryThemeStore(): ThemeStore & {
  readonly written: ThemeId[];
} {
  const written: ThemeId[] = [];
  return {
    written,
    read: () => written.at(-1) ?? null,
    write: (id) => {
      written.push(id);
    },
  };
}
