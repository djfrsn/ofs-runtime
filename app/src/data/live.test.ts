/** The live stream: what it says of itself, and which queries each of its messages makes stale. */
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { firstReads, followLive, type LiveState } from "./live.ts";
import { followsWork } from "../pages/task/depth-reads.ts";
import { EVERYTHING, type LiveKey, staleMarks } from "./stale.ts";

const SHOP = "storefront-00000001";
const DOCS = "docs-site-00000002";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

class Stream extends EventTarget {
  readyState = 0;
  closed = false;
  close(): void {
    this.closed = true;
  }
  say(type: string, data?: string): void {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }
}

/** Follows made-up streams; `streams` has each that was opened. */
function followed(onStale: (keys: readonly LiveKey[]) => void = () => {}) {
  const streams: Stream[] = [];
  const states: LiveState[] = [];
  const reads = firstReads();
  const stop = followLive({
    reads,
    openStream: () => {
      const stream = new Stream();
      streams.push(stream);
      return stream;
    },
    now: () => new Date(Date.now()),
    onState: (state) => states.push(state),
    onStale,
  });
  return { streams, states, reads, stop, latest: () => streams.at(-1) };
}

test("live, then paused since the first failure, then live again", () => {
  vi.setSystemTime(1000);
  const { streams, states, latest } = followed();
  latest()?.say("error");
  expect(states).toEqual([]);
  latest()?.say("hello");
  latest()?.say("error");
  vi.setSystemTime(9000);
  latest()?.say("error");
  latest()?.say("hello");
  expect(states).toEqual([
    { kind: "live" },
    { kind: "paused", since: new Date(1000) },
    { kind: "live" },
  ]);
  // The browser opens it again itself.
  expect(streams).toHaveLength(1);
});

test("a stream that has given up is opened anew, until the page stops following", () => {
  const { streams, stop, latest } = followed();
  const giveUp = () => {
    const stream = latest();
    if (stream) stream.readyState = 2;
    stream?.say("error");
  };
  giveUp();
  vi.advanceTimersByTime(3000);
  expect(streams).toHaveLength(2);
  giveUp();
  stop();
  vi.advanceTimersByTime(60_000);
  expect(streams).toHaveLength(2);
  expect(latest()?.closed).toBe(true);
});

/** Queries that follow a key each, the stream, and which of them were read since the last look. */
async function reading(follows: Record<string, LiveKey>) {
  const client = new QueryClient();
  const reads: string[] = [];
  const stops = Object.entries(follows).map(([name, key]) =>
    new QueryObserver(client, {
      queryKey: [name],
      queryFn: () => {
        reads.push(name);
        return name;
      },
      staleTime: Number.POSITIVE_INFINITY,
      meta: { follows: [key] },
    }).subscribe(() => {}),
  );
  const marks = staleMarks(client);
  const { latest } = followed(marks.mark);
  await vi.advanceTimersByTimeAsync(1000);
  return {
    client,
    marks,
    since: async (type: string, message?: Record<string, string>) => {
      reads.length = 0;
      latest()?.say(type, message && JSON.stringify(message));
      await vi.advanceTimersByTimeAsync(1000);
      return reads.toSorted();
    },
    stop: () => {
      for (const stop of stops) stop();
      marks.stop();
    },
  };
}

const KEYS = {
  "shop tasks": { factory: SHOP, kind: "tasks" },
  "shop ends": { factory: SHOP, kind: "ends" },
  "shop gates": { factory: SHOP, kind: "gates" },
  "shop proposals": { factory: SHOP, kind: "proposals" },
  "shop task 1": { factory: SHOP, kind: "task:t-1" },
  "shop task 2": { factory: SHOP, kind: "task:t-2" },
  "shop polls": { factory: SHOP, kind: "polls" },
  "shop plugin": { factory: SHOP, kind: "plugin:example.qa" },
  "shop plugins": { factory: SHOP, kind: "plugins" },
  "shop bench": { factory: SHOP, kind: "bench" },
  "shop plans": { factory: SHOP, kind: "plans" },
  "docs tasks": { factory: DOCS, kind: "tasks" },
  "all gates": { factory: "*", kind: "gates" },
} satisfies Record<string, LiveKey>;

test("an event marks the queries of its keys stale, and no other", async () => {
  const { since, marks, stop } = await reading(KEYS);
  const event = { factoryId: SHOP, taskId: "t-1" };
  expect(await since("append", { ...event, type: "turn.started" })).toEqual([
    "shop task 1",
    "shop tasks",
  ]);
  expect(await since("append", { ...event, type: "gate.opened" })).toEqual([
    "all gates",
    "shop gates",
    "shop proposals",
    "shop task 1",
    "shop tasks",
  ]);
  expect(
    await since("append", { ...event, type: "improvement.proposed" }),
  ).toEqual(["shop proposals", "shop task 1", "shop tasks"]);
  expect(await since("append", { ...event, type: "task.completed" })).toEqual([
    "all gates",
    "shop ends",
    "shop gates",
    "shop proposals",
    "shop task 1",
    "shop tasks",
  ]);
  expect(await since("polls", { factoryId: SHOP })).toEqual(["shop polls"]);
  expect(await since("plugins", { factoryId: SHOP })).toEqual(["shop plugins"]);
  expect(await since("bench", { factoryId: SHOP })).toEqual(["shop bench"]);
  expect(await since("plans", { factoryId: SHOP })).toEqual(["shop plans"]);
  expect(await since("bench", { wrong: "message" })).toEqual([]);
  expect(await since("append", { wrong: "message" })).toEqual([]);
  marks.mark([{ factory: SHOP, kind: "plugin:example.qa" }]);
  expect(await since("nothing")).toEqual(["shop plugin"]);
  stop();
});

test("a change of a running turn marks what follows that turn stale, and not what follows the task's log alone", async () => {
  const { since, stop } = await reading({
    ...KEYS,
    "shop turn 1": { factory: SHOP, kind: "turn:t-1" },
    "shop turn 2": { factory: SHOP, kind: "turn:t-2" },
    "docs turn 1": { factory: DOCS, kind: "turn:t-1" },
  });
  const turn = { factoryId: SHOP, taskId: "t-1" };
  expect(await since("turn", turn)).toEqual(["shop turn 1"]);
  expect(await since("turn", { factoryId: SHOP })).toEqual([]);
  expect(await since("turn")).toEqual([]);
  // An event of the task is no change of its turn: who follows both is told of each.
  expect(await since("append", { ...turn, type: "check.ran" })).toEqual([
    "shop task 1",
    "shop tasks",
  ]);
  stop();
});

test("a read of a task's work follows its log and its running turn, and is asked again for either", async () => {
  const client = new QueryClient();
  let reads = 0;
  const stopReading = new QueryObserver(client, {
    queryKey: ["work"],
    queryFn: () => {
      reads += 1;
      return reads;
    },
    staleTime: Number.POSITIVE_INFINITY,
    meta: followsWork(SHOP, "t-1"),
  }).subscribe(() => {});
  const marks = staleMarks(client);
  const { latest } = followed(marks.mark);
  await vi.advanceTimersByTimeAsync(1000);
  const said = async (type: string, message: Record<string, string>) => {
    const before = reads;
    latest()?.say(type, JSON.stringify(message));
    await vi.advanceTimersByTimeAsync(1000);
    return reads - before;
  };
  const mine = { factoryId: SHOP, taskId: "t-1" };
  expect(await said("turn", mine)).toBe(1);
  expect(await said("append", { ...mine, type: "check.ran" })).toBe(1);
  expect(await said("turn", { factoryId: SHOP, taskId: "t-2" })).toBe(0);
  expect(await said("turn", { factoryId: DOCS, taskId: "t-1" })).toBe(0);
  stopReading();
  marks.stop();
});

/** Something the page asks while its stream connects: what was asked of the server by now. */
async function askedEarly({ reads }: ReturnType<typeof followed>) {
  const asked: string[] = [];
  const ask = reads.held(async (path) => {
    asked.push(path);
    return new Response(path);
  });
  void ask("/api/overview");
  await vi.advanceTimersByTimeAsync(0);
  return { asked, ask };
}

test("the first reads wait for the stream to begin, and its beginning marks nothing", async () => {
  const marked: (readonly LiveKey[])[] = [];
  const at = followed((keys) => marked.push(keys));
  const { asked, ask } = await askedEarly(at);
  expect(asked).toEqual([]);
  at.latest()?.say("hello");
  await vi.advanceTimersByTimeAsync(5000);
  expect(asked).toEqual(["/api/overview"]);
  expect(marked).toEqual([]);
  expect(await (await ask("/api/frame")).text()).toBe("/api/frame");
  // The connection is lost and comes back: what happened meanwhile is told by nobody.
  at.latest()?.say("error");
  at.latest()?.say("hello");
  expect(marked).toEqual([[EVERYTHING]]);
  at.stop();
});

test.each([
  ["fails", (stream?: Stream) => stream?.say("error"), 0],
  ["is late", () => {}, 1000],
])(
  "when the stream %s the reads begin without it, and everything is marked once it is there",
  async (_, happens, after) => {
    const marked: (readonly LiveKey[])[] = [];
    const at = followed((keys) => marked.push(keys));
    const { asked } = await askedEarly(at);
    happens(at.latest());
    await vi.advanceTimersByTimeAsync(after);
    expect(asked).toEqual(["/api/overview"]);
    expect(marked).toEqual([]);
    at.latest()?.say("hello");
    expect(marked).toEqual([[EVERYTHING]]);
    at.stop();
  },
);

test("a connection after the first reads marks everything: what happened before it is told by nobody", async () => {
  const { since, stop } = await reading(KEYS);
  const every = Object.keys(KEYS).toSorted();
  expect(await since("hello")).toEqual(every);
  expect(await since("factories")).toEqual(every);
  stop();
});

test("a change during the reads of several queries is read once more by each, and then no more", async () => {
  const client = new QueryClient();
  const reads = { overview: 0, proposals: 0, quick: 0 };
  const slow = (name: keyof typeof reads, ms: number) =>
    new QueryObserver(client, {
      queryKey: [name],
      queryFn: async () => {
        reads[name] += 1;
        await new Promise((resolve) => setTimeout(resolve, ms));
        return name;
      },
      staleTime: Number.POSITIVE_INFINITY,
      meta: { follows: [{ factory: SHOP, kind: "tasks" }] },
    }).subscribe(() => {});
  const stops = [
    slow("overview", 400),
    slow("proposals", 700),
    slow("quick", 10),
  ];
  const { mark, stop } = staleMarks(client);
  await vi.advanceTimersByTimeAsync(50);
  mark([EVERYTHING]);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(reads).toEqual({ overview: 2, proposals: 2, quick: 2 });
  for (const end of stops) end();
  stop();
});

test("a change during a read is read after it, and many together are one read", async () => {
  const client = new QueryClient();
  let reads = 0;
  const stop = new QueryObserver(client, {
    queryKey: ["slow"],
    queryFn: async () => {
      reads += 1;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return reads;
    },
    staleTime: Number.POSITIVE_INFINITY,
    meta: { follows: [{ factory: SHOP, kind: "tasks" }] },
  }).subscribe(() => {});
  const { mark, stop: stopMarks } = staleMarks(client);
  for (let at = 0; at < 5; at += 1) mark([{ factory: SHOP, kind: "tasks" }]);
  await vi.advanceTimersByTimeAsync(900);
  expect(reads).toBe(1);
  await vi.advanceTimersByTimeAsync(3000);
  expect(reads).toBe(2);
  expect(client.getQueryData(["slow"])).toBe(2);
  stop();
  stopMarks();
});
