import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  type FakeAnswer,
  fakeFetcher,
  fakeServices,
  json,
  text,
} from "../testing/fakes.ts";
import {
  ApiError,
  getParsed,
  getText,
  isSameOriginPath,
  settle,
} from "./api.ts";
import { inboxCountSchema } from "./schemas.ts";
import {
  type Services,
  ServicesProvider,
  useOnDemand,
  useResource,
} from "./services.tsx";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const COUNT = { now: "2026-03-08T12:00:00Z", open: 3, failed: 1, needsYou: 4 };
const TEXT_PATH = "/api/task/t-1/text/e-1?path=reply&offset=0&limit=65536";

function wrapper(services: Services) {
  return (props: { readonly children: ReactNode }) => (
    <ServicesProvider services={services}>{props.children}</ServicesProvider>
  );
}

test("only a path on this page's own server is asked for", async () => {
  expect(isSameOriginPath("/api/tasks?x=1")).toBe(true);
  for (const path of [
    "",
    "api/tasks",
    "//evil.example/api",
    "/\\evil.example",
    "https://evil.example/api",
    "/api/a\nb",
    "/api/a\u007f",
  ]) {
    expect(isSameOriginPath(path)).toBe(false);
  }
  const fetcher = fakeFetcher(new Map());
  const refused = getParsed(fetcher, "//evil.example/x", inboxCountSchema);
  await expect(refused).rejects.toBeInstanceOf(ApiError);
  await expect(refused).rejects.toMatchObject({ status: 0 });
  await expect(getText(fetcher, "https://evil.example/x")).rejects.toThrow(
    /its own server only/,
  );
  expect(fetcher.asked).toEqual([]);
});

test("a text answer comes with its size and where the next page starts", async () => {
  const fetcher = fakeFetcher(
    new Map<string, FakeAnswer>([
      [
        TEXT_PATH,
        text("<b>hello</b>", {
          "X-Total-Size": "70000",
          "X-Next-Offset": "65536",
        }),
      ],
      ["/api/last", text("end", { "X-Total-Size": "3" })],
      ["/api/odd", text("x", { "X-Total-Size": "-1", "X-Next-Offset": "1e3" })],
      ["/api/gone", json({ error: "no such event" }, 404)],
    ]),
  );
  await expect(getText(fetcher, TEXT_PATH)).resolves.toEqual({
    text: "<b>hello</b>",
    totalSize: 70000,
    nextOffset: 65536,
  });
  await expect(getText(fetcher, "/api/last")).resolves.toEqual({
    text: "end",
    totalSize: 3,
    nextOffset: null,
  });
  await expect(getText(fetcher, "/api/odd")).resolves.toEqual({
    text: "x",
    totalSize: null,
    nextOffset: null,
  });
  await expect(getText(fetcher, "/api/gone")).rejects.toMatchObject({
    status: 404,
    message: "no such event",
  });
});

test("a request on demand settles to a value, never a rejection", async () => {
  await expect(settle(Promise.resolve(1))).resolves.toEqual({
    kind: "ready",
    data: 1,
  });
  await expect(
    settle(Promise.reject(new ApiError(403, "refused"))),
  ).resolves.toEqual({ kind: "failed", message: "refused", status: 403 });
  await expect(settle(Promise.reject(new Error("offline")))).resolves.toEqual({
    kind: "failed",
    message: "offline",
    status: 0,
  });
  await expect(settle(Promise.reject("odd"))).resolves.toEqual({
    kind: "failed",
    message: "odd",
    status: 0,
  });
});

test("a view fetches JSON and text on demand through the page's services", async () => {
  const { services, fetcher } = fakeServices(
    new Map<string, FakeAnswer>([
      ["/api/inbox/count", json(COUNT)],
      ["/api/bad", json({ ...COUNT, open: "three" })],
      [TEXT_PATH, text("a reply", { "X-Total-Size": "7" })],
    ]),
  );
  const { result, rerender } = renderHook(() => useOnDemand(), {
    wrapper: wrapper(services),
  });
  const first = result.current;
  rerender();
  expect(result.current).toBe(first);
  expect(fetcher.asked).toEqual([]);

  await expect(
    result.current.json("/api/inbox/count", inboxCountSchema),
  ).resolves.toEqual({ kind: "ready", data: COUNT });
  const bad = await result.current.json("/api/bad", inboxCountSchema);
  expect(bad).toMatchObject({ kind: "failed", status: 200 });
  expect(bad.kind === "failed" ? bad.message : "").toMatch(/at open/);
  await expect(result.current.text(TEXT_PATH)).resolves.toEqual({
    kind: "ready",
    data: { text: "a reply", totalSize: 7, nextOffset: null },
  });
  await expect(result.current.text("/api/none")).resolves.toEqual({
    kind: "failed",
    message: "no route /api/none",
    status: 404,
  });
});

test("a hook outside the services says so", () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(() => renderHook(() => useOnDemand())).toThrow(
    "A view was rendered outside ServicesProvider",
  );
});

test("a resource that does not follow the feed is loaded once for its path", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { services, source, fetcher } = fakeServices(
    new Map([
      ["/api/inbox/count", json(COUNT)],
      ["/api/inbox/count?x=2", json({ ...COUNT, open: 2 })],
    ]),
  );
  const { result, rerender } = renderHook(
    (props: { path: string }) =>
      useResource(props.path, inboxCountSchema, { follow: false }),
    { wrapper: wrapper(services), initialProps: { path: "/api/inbox/count" } },
  );
  await waitFor(() => expect(result.current.kind).toBe("ready"));
  const event = { factoryId: "f", seq: 1, taskId: "t", type: "task.created" };
  act(() => {
    source.connection().onAppend(JSON.stringify(event));
    source.connection().onFactories();
    vi.advanceTimersByTime(500);
  });
  expect(fetcher.asked).toEqual(["/api/inbox/count"]);

  rerender({ path: "/api/inbox/count?x=2" });
  await waitFor(() =>
    expect(result.current).toEqual({
      kind: "ready",
      data: { ...COUNT, open: 2 },
    }),
  );
  expect(fetcher.asked).toEqual(["/api/inbox/count", "/api/inbox/count?x=2"]);
});

test("a resource with refreshMs is read again on that interval, with no event at all", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { services, fetcher } = fakeServices(
    new Map([["/api/inbox/count", json(COUNT)]]),
  );
  const { result, unmount } = renderHook(
    () =>
      useResource("/api/inbox/count", inboxCountSchema, { refreshMs: 1000 }),
    { wrapper: wrapper(services) },
  );
  await waitFor(() => expect(result.current.kind).toBe("ready"));
  expect(fetcher.asked).toEqual(["/api/inbox/count"]);

  // What the server computes from its own clock (a gate's note) changes with no event to follow.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2500);
  });
  expect(fetcher.asked).toEqual([
    "/api/inbox/count",
    "/api/inbox/count",
    "/api/inbox/count",
  ]);
  // It is still ready while it re-reads: a re-read never shows the view as loading.
  expect(result.current.kind).toBe("ready");

  // And the interval goes with the view.
  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(fetcher.asked).toHaveLength(3);
});
