/**
 * Response times of the control room's data on the fixture home and on the large case (a factory
 * with 500 tasks, a task with 5,000 events). Times are printed for the record; the bounds are
 * loose so a slow CI machine passes, and far below what makes a page feel slow.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  EventsPageResponse,
  OverviewResponse,
  TaskResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import {
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

async function timed<T>(
  fn: () => Promise<T>,
): Promise<{ ms: number; value: T }> {
  const start = performance.now();
  const value = await fn();
  return { ms: Math.round(performance.now() - start), value };
}

describe("response times", () => {
  let small: Fixture;
  let large: Fixture;
  let ui: Running;
  let uiLarge: Running;

  beforeAll(async () => {
    small = await makeFixture();
    large = await makeFixture({ large: true });
    ui = await serve(small);
    uiLarge = await serve(large);
  }, 180_000);

  afterAll(async () => {
    await ui?.close();
    await uiLarge?.close();
    small?.cleanup();
    large?.cleanup();
  });

  it("writes separate manifests with the bulk data only in the large copy", () => {
    expect(small.manifest.home).not.toBe(large.manifest.home);
    expect(small.manifest.large).toBeUndefined();
    expect(large.manifest.large?.bulkTasks).toBe(501);
    for (const { manifest } of [small, large]) {
      const path = join(manifest.home, "..", "fixture.json");
      expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(manifest);
    }
  });

  it("first view of the fixture home (page, overview, task list) in well under 1 s", async () => {
    const port = ui.server.port;
    const {
      ms,
      value: [, overview, tasks],
    } = await timed(() =>
      Promise.all([
        http(port, "/"),
        json<OverviewResponse>(port, "/api/overview"),
        json<TasksResponse>(port, "/api/tasks"),
      ]),
    );
    console.log(`fixture home: first view data ${ms} ms`);
    expect(ms).toBeLessThan(1000);
    expect(overview.factories).toHaveLength(3);
    expect(tasks.tasks).toHaveLength(12);
  });

  it("a factory with 500 tasks and a task with 5,000 events stay fast", async () => {
    const port = uiLarge.server.port;
    if (large.manifest.large === undefined)
      throw new Error("the fixture was made without its large case");
    const big = large.manifest.large.bigTask;
    expect(large.manifest.large?.bigTaskEvents).toBeGreaterThanOrEqual(5000);

    const overview = await timed(() =>
      json<OverviewResponse>(port, "/api/overview"),
    );
    const bulk = overview.value.factories.find(
      (f) => f.name === "bulk-imports",
    );
    expect(bulk?.counts.queued).toBe(501);

    const list = await timed(() => json<TasksResponse>(port, "/api/tasks"));
    expect(list.value.tasks.length).toBe(513);
    const listBytes = JSON.stringify(list.value).length;

    const header = await timed(() =>
      json<TaskResponse>(port, `/api/task/${big}`),
    );
    expect(header.value.task.eventCount).toBeGreaterThanOrEqual(5000);

    const first = await timed(() =>
      json<EventsPageResponse>(port, `/api/task/${big}/events`),
    );
    expect(first.value.events).toHaveLength(500);

    const all = await timed(async () => {
      let after = 0;
      let n = 0;
      for (;;) {
        const page = await json<EventsPageResponse>(
          port,
          `/api/task/${big}/events?after=${after}&limit=1000`,
        );
        n += page.events.length;
        if (page.done) return n;
        after = page.next;
      }
    });
    expect(all.value).toBe(header.value.task.eventCount);

    // A second overview reads only what is new since the first (the per-factory index).
    const again = await timed(() =>
      json<OverviewResponse>(port, "/api/overview"),
    );

    console.log(
      `large home: overview ${overview.ms} ms (again ${again.ms} ms), task list ${list.ms} ms (${list.value.tasks.length} tasks, ${listBytes} bytes), ` +
        `task header ${header.ms} ms, first events page ${first.ms} ms, all ${all.value} events in pages ${all.ms} ms`,
    );
    expect(overview.ms).toBeLessThan(3000);
    expect(again.ms).toBeLessThan(500);
    expect(list.ms).toBeLessThan(1000);
    expect(header.ms).toBeLessThan(1000);
    expect(first.ms).toBeLessThan(1000);
    expect(all.ms).toBeLessThan(3000);
    // The list carries no prompt or reply: about 0.5 KiB per task.
    expect(listBytes / list.value.tasks.length).toBeLessThan(800);
  });
});
