/** One visit of a task in depth, and its events, over the fixture home (`src/ui/server/api/visit.ts`). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";
import type { EventsPageResponse } from "../../src/ui/server/api-types.js";
import type { TaskCourseResponse } from "../../src/ui/server/api/course-types.js";
import type {
  TaskVisitResponse,
  VisitEventsResponse,
  VisitOfEventResponse,
} from "../../src/ui/server/api/visit-types.js";
import {
  FIXTURE_HOOK_MS,
  http,
  idOf,
  itemAt,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;
/** A task of the fixture that a reviewer looked at. */
let task: string;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
  task = idOf(fixture.manifest.tasks, "proof");
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const visit = (n: number) =>
  json<TaskVisitResponse>(port, `/api/task/${task}/visit/${n}`);
const events = (n: number, query = "") =>
  json<VisitEventsResponse>(
    port,
    `/api/task/${task}/visit/${n}/events${query}`,
  );

describe("GET /api/task/<id>/visit/<n>", () => {
  it("gives visit 1 of a task: its stage, its turns, its counts, and the review that looked at it", async () => {
    const { visits } = await json<TaskCourseResponse>(
      port,
      `/api/task/${task}/course`,
    );
    const first = await visit(1);
    expect(first).toMatchObject({
      n: 1,
      of: visits.length,
      stage: itemAt(visits, 0).stage,
      visit: 1,
      startedAt: itemAt(visits, 0).startedAt,
    });
    expect(first.maxVisits).toBeGreaterThan(0);
    expect(first.turns.length).toBeGreaterThan(0);
    expect(first.turns.every((turn) => turn.event !== undefined)).toBe(true);
    expect(first.total).toBe(
      Object.values(first.counts).reduce((sum, count) => sum + count, 0),
    );
    // A reviewer looked at the task: every visit before its review names that review.
    const all = await Promise.all(visits.map((v) => visit(v.n)));
    const reviewed = all.filter((v) => v.reviewedBy !== undefined);
    expect(reviewed.length).toBeGreaterThan(0);
    // What it says of the review is what the course says of that visit.
    const review = itemAt(visits, 2).review;
    expect(reviewed.map((v) => v.n)).toEqual([1, 2]);
    for (const one of reviewed)
      expect(one.reviewedBy).toEqual({
        n: 3,
        stage: "review",
        tier: review?.tier,
        tierReasons: review?.tierReasons,
        adapter: review?.reviewer?.adapter,
        model: review?.reviewer?.model,
        role: review?.reviewer?.role,
        independence: review?.reviewer?.independence,
      });
    expect(review?.tier).toBeDefined();
    expect(review?.reviewer?.adapter).toBeDefined();
    // Every event after the first stage began is of exactly one visit.
    const log = await json<EventsPageResponse>(
      port,
      `/api/task/${task}/events?limit=1000`,
    );
    const inVisits = log.events.filter((e) => e.seq >= itemAt(visits, 0).seq);
    expect(all.reduce((sum, v) => sum + v.total, 0)).toBe(inVisits.length);
  });
});

describe("GET /api/task/<id>/visit/<n>/events and /visit/of/<event>", () => {
  it("pages the events of a visit, by kind when asked", async () => {
    const first = await visit(1);
    const turns = await events(1, "?kind=turns");
    expect(turns.done).toBe(true);
    expect(turns.events).toHaveLength(first.counts.turns);
    expect(new Set(turns.events.map((e) => e.kind))).toEqual(
      new Set(["turns"]),
    );
    // Without a kind, every kind but the runtime's own.
    const plain = await events(1);
    expect(plain.events).toHaveLength(first.total - first.counts.runtime);
    expect(plain.events.some((e) => e.kind === "runtime")).toBe(false);
    expect(itemAt(plain.events, 0).type).toBe("stage.started");
    const both = await events(1, "?kind=runtime,turns");
    expect(both.events).toHaveLength(first.counts.runtime + first.counts.turns);
    // A text of an event is a reference, as in the task's own events.
    const completed = turns.events.find((e) => e.type === "turn.completed");
    expect(completed?.payload).toMatchObject({ reply: { $text: true } });

    // Page by page, the same events in the same order; none of another visit.
    const paged: number[] = [];
    let after = 0;
    for (let page = 0; page < 100; page += 1) {
      const one = await events(1, `?limit=2&after=${after}`);
      expect(one.events.length).toBeLessThanOrEqual(2);
      paged.push(...one.events.map((e) => e.seq));
      after = one.next;
      if (one.done) break;
    }
    expect(paged).toEqual(plain.events.map((e) => e.seq));
    const second = await events(2);
    expect(itemAt(second.events, 0).seq).toBeGreaterThan(paged.at(-1) ?? 0);
  });

  it("says which visit an event is of", async () => {
    const second = await events(2);
    const inSecond = itemAt(second.events, second.events.length - 1);
    expect(
      await json<VisitOfEventResponse>(
        port,
        `/api/task/${task}/visit/of/${inSecond.id}`,
      ),
    ).toMatchObject({ n: 2, seq: inSecond.seq });
    const log = await json<EventsPageResponse>(
      port,
      `/api/task/${task}/events?limit=1`,
    );
    const created = itemAt(log.events, 0);
    expect(
      await json<VisitOfEventResponse>(
        port,
        `/api/task/${task}/visit/of/${created.id}`,
      ),
    ).toEqual({ n: null, seq: created.seq, kind: "other" });
  });

  it("passes an event of a type it does not know through, with its payload, as kind other", async () => {
    const unknown = fixture.manifest.injected.unknownType;
    const holder = idOf(fixture.manifest.tasks, "completed");
    const { n } = await json<VisitOfEventResponse>(
      port,
      `/api/task/${holder}/visit/of/${unknown}`,
    );
    const page = await json<VisitEventsResponse>(
      port,
      `/api/task/${holder}/visit/${n}/events?kind=other&limit=500`,
    );
    expect(page.events.find((e) => e.id === unknown)).toMatchObject({
      type: "deploy.announced",
      kind: "other",
      payload: {
        environment: "staging",
        note: "An event type from a later runtime version.",
      },
    });
  });
});

describe("a visit whose turn's model was corrected", () => {
  it("names the corrected model, though the correction stands after the visit's range", async () => {
    const first = await visit(1);
    const second = await visit(2);
    const last = itemAt(first.turns, first.turns.length - 1).event ?? "";
    expect(first.model).toBeDefined();
    const entry = ui.home.registered().find((e) => e.name === "docs-site");
    if (entry === undefined) throw new Error("the fixture has no docs-site");
    const store = Store.open(
      { name: "docs-site", root: entry.path },
      { env: fixture.env, now: () => FIXTURE_NOW },
    );
    try {
      const turn = store.events(task).find(({ id }) => id === last);
      if (turn === undefined) throw new Error("the visit's turn is stored");
      store.append(
        task,
        [
          newEvent("turn.corrected", {
            turn: turn.id,
            seq: turn.seq,
            model: "model-a-1",
            source: "the agent's record",
            actor: { kind: "person", name: "alex", via: "cli" },
          }),
        ],
        { runId: rootRunId(task) },
      );
    } finally {
      store.close();
    }
    expect(await visit(1)).toEqual({ ...first, model: "model-a-1" });
    expect((await visit(2)).model).toBe(second.model);
  });
});

describe("what the visit routes refuse", () => {
  it("answers 400 for what names no visit, kind or event, 404 for what the task has not, 405 for a POST", async () => {
    const other = idOf(fixture.manifest.tasks, "completed");
    const foreign = itemAt(
      (
        await json<EventsPageResponse>(
          port,
          `/api/task/${other}/events?limit=1`,
        )
      ).events,
      0,
    ).id;
    const status = async (path: string, method = "GET") =>
      (await http(port, `/api/task/${task}${path}`, { method })).status;
    expect(await status("/visit/0")).toBe(400);
    expect(await status("/visit/abc")).toBe(400);
    expect(await status("/visit/1234567")).toBe(400);
    expect(await status("/visit/of")).toBe(400);
    expect(await status("/visit/1/events?kind=turns,nope")).toBe(400);
    expect(await status("/visit/1/events?kind=")).toBe(400);
    expect(await status("/visit/1/events?limit=x")).toBe(400);
    expect(await status("/visit/abc/events")).toBe(400);
    expect(await status("/visit/of/nope")).toBe(400);
    expect(await status("/visit/of/events")).toBe(400);
    expect(await status("/visit/999")).toBe(404);
    expect(await status("/visit/999/events")).toBe(404);
    expect(await status("/visit/of/e-zzzzzzzz")).toBe(404);
    expect(await status(`/visit/of/${foreign}`)).toBe(404);
    expect((await http(port, "/api/task/nope/visit/1")).status).toBe(400);
    expect((await http(port, "/api/task/t-zzzzzzzz/visit/1")).status).toBe(404);
    expect(await status("/visit/1", "POST")).toBe(405);
    expect(await status("/visit/1/events", "POST")).toBe(405);
    expect(await status(`/visit/of/${foreign}`, "POST")).toBe(405);
  });
});
