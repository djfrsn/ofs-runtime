import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LiveAppend } from "../../../src/ui/server/api-types.ts";
import { type FakeFeedSource, fakeServices, json } from "../testing/fakes.ts";
import { feedMatcher } from "./feed.ts";
import { inboxCountSchema } from "./schemas.ts";
import {
  type ResourceOptions,
  type Services,
  ServicesProvider,
  useResource,
} from "./services.tsx";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

const COUNT = { now: "2026-03-08T12:00:00Z", open: 3, failed: 1, needsYou: 4 };
const PATH = "/api/inbox/count";

function message(over: Partial<LiveAppend>): LiveAppend {
  return {
    factoryId: "f-1",
    seq: 1,
    taskId: "t-1",
    type: "turn.completed",
    ...over,
  };
}

test("a filter holds for a task, a factory, some types, or all of them at once", () => {
  const all = feedMatcher({});
  expect(all([message({})])).toBe(true);

  const task = feedMatcher({ taskId: "t-1" });
  expect(task([message({ taskId: "t-2" })])).toBe(false);
  expect(task([message({ taskId: "t-2" }), message({})])).toBe(true);

  const factory = feedMatcher({ factoryId: "f-2" });
  expect(factory([message({})])).toBe(false);
  expect(factory([message({ factoryId: "f-2" })])).toBe(true);

  const types = feedMatcher({ types: ["task.created", "gate."] });
  expect(types([message({ type: "task.created" })])).toBe(true);
  expect(types([message({ type: "gate.answered" })])).toBe(true);
  expect(types([message({ type: "task.created.more" })])).toBe(false);
  expect(types([message({ type: "turn.completed" })])).toBe(false);

  const both = feedMatcher({ taskId: "t-1", factoryId: "f-2" });
  expect(both([message({})])).toBe(false);
  expect(both([message({ factoryId: "f-2" })])).toBe(true);
});

test("an empty batch (a factory became readable) concerns every filter", () => {
  expect(feedMatcher({ taskId: "t-9", types: ["x"] })([])).toBe(true);
});

function wrapper(services: Services) {
  return (props: { readonly children: ReactNode }) => (
    <ServicesProvider services={services}>{props.children}</ServicesProvider>
  );
}

function mount(options: ResourceOptions) {
  const fakes = fakeServices(new Map([[PATH, json(COUNT)]]));
  const hook = renderHook(
    (props: { options: ResourceOptions }) =>
      useResource(PATH, inboxCountSchema, props.options),
    { wrapper: wrapper(fakes.services), initialProps: { options } },
  );
  return { ...fakes, hook };
}

/** Sends events through the feed and lets its batch (150 ms) and the requests settle. */
async function send(
  source: FakeFeedSource,
  messages: readonly LiveAppend[],
  wait = 200,
): Promise<void> {
  await act(async () => {
    for (const m of messages) source.connection().onAppend(JSON.stringify(m));
    await vi.advanceTimersByTimeAsync(wait);
  });
}

test("with no options, every new event reloads, as before", async () => {
  const { source, fetcher, hook } = mount({});
  await waitFor(() => expect(hook.result.current.kind).toBe("ready"));
  await send(source, [message({ taskId: "t-other", factoryId: "f-other" })]);
  expect(fetcher.asked).toEqual([PATH, PATH]);
});

test("a filtered resource reloads on its own events and on an empty batch only", async () => {
  const { source, fetcher, hook } = mount({ filter: { taskId: "t-1" } });
  await waitFor(() => expect(hook.result.current.kind).toBe("ready"));
  await send(source, [message({ taskId: "t-2" })]);
  expect(fetcher.asked).toEqual([PATH]);
  await send(source, [message({ taskId: "t-2" }), message({ seq: 2 })]);
  expect(fetcher.asked).toEqual([PATH, PATH]);
  await act(async () => {
    source.connection().onFactories();
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(fetcher.asked).toEqual([PATH, PATH, PATH]);
});

test("a new filter, or the same one written again, does not reload by itself; it applies to the next events", async () => {
  const { source, fetcher, hook } = mount({
    filter: { factoryId: "f-1", types: ["gate."] },
  });
  await waitFor(() => expect(hook.result.current.kind).toBe("ready"));
  hook.rerender({
    options: { filter: { factoryId: "f-1", types: ["gate."] } },
  });
  hook.rerender({
    options: { filter: { factoryId: "f-1", types: ["gate."] } },
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(fetcher.asked).toEqual([PATH]);
  hook.rerender({ options: { filter: { factoryId: "f-2" } } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(fetcher.asked).toEqual([PATH]);
  expect(hook.result.current.kind).toBe("ready");
  await send(source, [message({ factoryId: "f-1", type: "gate.opened" })]);
  expect(fetcher.asked).toEqual([PATH]);
  await send(source, [message({ factoryId: "f-2" })]);
  expect(fetcher.asked).toEqual([PATH, PATH]);
});

test("a debounced resource reloads once for the events of its wait, and never waits to start", async () => {
  const { source, fetcher, hook } = mount({
    filter: { factoryId: "f-1" },
    debounceMs: 250,
  });
  await waitFor(() => expect(hook.result.current.kind).toBe("ready"));
  expect(fetcher.asked).toEqual([PATH]);
  await send(source, [message({})], 160);
  await send(source, [message({ seq: 2 })], 160);
  expect(fetcher.asked).toEqual([PATH]);
  await send(source, [], 200);
  expect(fetcher.asked).toEqual([PATH, PATH]);
  await send(source, [message({ factoryId: "f-9" })], 600);
  expect(fetcher.asked).toEqual([PATH, PATH]);
});

test("a reload still waiting when the view goes is not made", async () => {
  const { source, fetcher, hook } = mount({ debounceMs: 250 });
  await waitFor(() => expect(hook.result.current.kind).toBe("ready"));
  await send(source, [message({})], 160);
  hook.unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(fetcher.asked).toEqual([PATH]);
});
