import { afterEach, expect, test, vi } from "vitest";
import { fakeFetcher, FakeFeedSource, json } from "../testing/fakes.ts";
import { ApiError, getParsed } from "./api.ts";
import type { FeedState } from "./feed.ts";
import { LiveFeed } from "./feed.ts";
import { inboxCountSchema } from "./schemas.ts";

afterEach(() => {
  vi.useRealTimers();
});

const COUNT = { now: "2026-03-08T12:00:00Z", open: 3, failed: 1, needsYou: 4 };

test("a response is parsed by its schema", async () => {
  const fetcher = fakeFetcher(new Map([["/api/inbox/count", json(COUNT)]]));
  await expect(
    getParsed(fetcher, "/api/inbox/count", inboxCountSchema),
  ).resolves.toEqual(COUNT);
});

test("a refusal carries the server's own message, or its status line", async () => {
  const fetcher = fakeFetcher(
    new Map([
      ["/api/a", json({ error: "no such task" }, 404)],
      ["/api/b", { status: 500, body: "not json" }],
      ["/api/c", json({ other: 1 }, 403)],
    ]),
  );
  const refusal = getParsed(fetcher, "/api/a", inboxCountSchema);
  await expect(refusal).rejects.toBeInstanceOf(ApiError);
  await expect(refusal).rejects.toMatchObject({
    status: 404,
    message: "no such task",
  });
  await expect(
    getParsed(fetcher, "/api/b", inboxCountSchema),
  ).rejects.toMatchObject({
    status: 500,
  });
  await expect(
    getParsed(fetcher, "/api/c", inboxCountSchema),
  ).rejects.toMatchObject({
    status: 403,
  });
});

test("an answer of another form is an error that says where it differs", async () => {
  const fetcher = fakeFetcher(
    new Map([["/api/x", json({ ...COUNT, open: "three" })]]),
  );
  await expect(getParsed(fetcher, "/api/x", inboxCountSchema)).rejects.toThrow(
    /at open/,
  );
});

test("the feed goes live on hello, and batches new events", () => {
  vi.useFakeTimers();
  const source = new FakeFeedSource();
  const feed = new LiveFeed(source.source, new Date(0));
  const states: FeedState[] = [];
  const batches: number[] = [];
  feed.onState((state) => states.push(state));
  const stopListening = feed.onAppend((messages) =>
    batches.push(messages.length),
  );
  feed.start();
  feed.start();
  expect(source.opened).toBe(1);
  expect(feed.current.live).toBe(false);

  source.connection().onHello();
  source.connection().onHello();
  expect(states).toEqual([{ live: true }]);

  const event = { factoryId: "f", seq: 1, taskId: "t", type: "task.created" };
  source.connection().onAppend(JSON.stringify(event));
  source.connection().onAppend(JSON.stringify({ ...event, seq: 2 }));
  source.connection().onAppend("not json");
  source.connection().onAppend(JSON.stringify({ seq: "x" }));
  vi.advanceTimersByTime(200);
  expect(batches).toEqual([2]);

  source.connection().onFactories();
  expect(batches).toEqual([2, 0]);
  stopListening();
  source.connection().onFactories();
  expect(batches).toEqual([2, 0]);
});

test("a dropped feed says since when, and one that gave up is opened again", () => {
  vi.useFakeTimers();
  const source = new FakeFeedSource();
  const feed = new LiveFeed(source.source, new Date(0));
  feed.start();
  source.connection().onHello();
  source.connection().onError(false);
  expect(feed.current.live).toBe(false);
  expect(source.opened).toBe(1);
  source.connection().onError(true);
  expect(source.closed).toBe(1);
  vi.advanceTimersByTime(3000);
  expect(source.opened).toBe(2);

  source
    .connection()
    .onAppend(
      JSON.stringify({ factoryId: "f", seq: 1, taskId: "t", type: "x" }),
    );
  source.connection().onError(true);
  feed.stop();
  vi.advanceTimersByTime(5000);
  expect(source.opened).toBe(2);
});
