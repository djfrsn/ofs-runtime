/** What happened in a visit, as the page lists it (`GET /api/task/<id>/visit/<n>/activity`). */
import { get } from "node:http";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type LiveToolCall, Store } from "../../src/exec/store.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";
import type { LiveThought } from "../../src/model/conversation.js";
import type { TaskCourseResponse } from "../../src/ui/server/api/course-types.js";
import type { ConversationResponse } from "../../src/ui/server/api/conversation-types.js";
import type {
  ActivityUnit,
  TaskVisitResponse,
  TurnCallsResponse,
  VisitActivityResponse,
  VisitOfEventResponse,
} from "../../src/ui/server/api/visit-types.js";
import {
  FIXTURE_HOOK_MS,
  http,
  idOf,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

const RUNNER = "runner-live.1";
const HOUR = 3_600_000;

let fixture: Fixture;
let ui: Running;
/** A task whose runner died in the middle of a turn: its log has the turn's start and no end. */
let task: string;
let visit: number;

/** The store of the task's factory, opened to write as a runner does. */
function store<T>(use: (store: Store) => T): T {
  const entry = ui.home.registered().find((e) => e.name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  const opened = Store.open(
    { name: "storefront", root: entry.path },
    { env: fixture.env, now: () => FIXTURE_NOW },
  );
  try {
    return use(opened);
  } finally {
    opened.close();
  }
}

const under = (rest: string) => `/api/task/${task}/visit/${rest}`;
const read = (search = "", n: number | "all" = visit) =>
  json<VisitActivityResponse>(ui.server.port, under(`${n}/activity${search}`));

/** A row in a word or two, so that a list of them can be read. */
function said(unit: ActivityUnit): string {
  if ("event" in unit) return unit.event.type;
  if ("turn" in unit)
    return `turn ${unit.turn.n}${unit.turn.running ? " running" : ""}, ${unit.turn.calls} calls`;
  if ("call" in unit) return `call ${unit.call.n}`;
  const { from, to, of, n } = unit.calls;
  return `calls ${from + 1} to ${to} of ${of}, turn ${n}`;
}

/** Another runner takes the turn the log holds open, and records these calls of it. */
function running(
  toolCalls: LiveToolCall[],
  thoughts: LiveThought[] = [],
): void {
  store((s) => {
    const turn = s.events(task).findLast((e) => e.type === "turn.started");
    expect(s.acquireLease(task, RUNNER, HOUR).ok).toBe(true);
    const written = s.putLiveTurn({
      taskId: task,
      sessionKey: `${task}:test`,
      startedEvent: turn?.id ?? "",
      runner: RUNNER,
      startedAt: Date.parse("2026-12-01T10:00:00.000Z"),
      updatedAt: Date.parse("2026-12-01T10:00:08.000Z"),
      toolCalls,
      thoughts,
    });
    expect(written).toBe(true);
  });
}

const call = (at: number, more: Partial<LiveToolCall> = {}) => ({
  kind: "execute",
  title: `step ${at}`,
  command: `step ${at}`,
  permission: "allowed" as const,
  startedAt: "2026-12-01T10:00:01.000Z",
  permissionAt: "2026-12-01T10:00:02.000Z",
  endedAt: "2026-12-01T10:00:04.000Z",
  status: "completed",
  ...more,
});

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  task = idOf(fixture.manifest.tasks, "running");
  const course = await json<TaskCourseResponse>(
    ui.server.port,
    `/api/task/${task}/course`,
  );
  visit = course.visits.length;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

it("gives a short visit whole, a turn as one row", async () => {
  const answer = await read();
  expect(answer.middle).toBeUndefined();
  expect(answer.live).toBe(false);
  expect(answer.start.map(said)).toEqual(["stage.started", "turn 1, 0 calls"]);
  expect(answer.end).toEqual([]);
  expect(answer.total).toBe(2);
  expect(answer.counts).toMatchObject({ turns: 1, permissions: 0, other: 1 });
});

it("lists the thoughts of a running turn between its calls, with their newest words", async () => {
  const at = "2026-12-01T10:00:05.000Z";
  running(
    [call(1), call(2)],
    [
      { after: 0, at, endedAt: at, text: "First", summary: true },
      { after: 2, at, text: "" },
    ],
  );
  const { turns } = await json<ConversationResponse>(
    ui.server.port,
    `/api/task/${task}/visit/${visit}/conversation`,
  );
  const entries = turns
    .at(-1)
    ?.entries.map((one) => (one.type === "call" ? one.n : one));
  expect(entries).toEqual([
    { type: "thinking", at, endedAt: at, newest: "First", summary: true },
    1,
    2,
    { type: "thinking", at, newest: "" },
  ]);
});

it("gives the start and the newest calls of a running turn, and the middle when it is asked for", async () => {
  running([
    ...Array.from({ length: 38 }, (_, at) => call(at + 1)),
    call(39, {
      permission: "denied",
      permissionReason: "no new packages without a person",
      permissionFrom: "factory",
      status: "failed",
    }),
    {
      kind: "read",
      title: "Read a.ts",
      startedAt: "2026-12-01T10:00:06.000Z",
      output: "12 of 40",
    },
  ]);
  const answer = await read();
  expect(answer.live).toBe(true);
  expect(answer.total).toBe(42);
  expect(answer.counts).toMatchObject({ turns: 1, permissions: 40 });
  expect(answer.start.map(said)).toEqual([
    "stage.started",
    "turn 1 running, 40 calls",
  ]);
  expect(answer.end.map(said)).toEqual(
    [35, 36, 37, 38, 39, 40].map((n) => `call ${n}`),
  );
  expect(answer.middle).toEqual({
    count: 34,
    calls: 34,
    turns: 0,
    commits: 0,
    failedChecks: 0,
    deniedCalls: 0,
  });
  // A call has its own time, and its command is said once.
  expect(answer.end[3]).toEqual({
    call: {
      turn: expect.any(Number),
      n: 38,
      kind: "execute",
      title: "step 38",
      decision: "allowed",
      status: "completed",
      at: "2026-12-01T10:00:02.000Z",
      endedAt: "2026-12-01T10:00:04.000Z",
    },
  });
  const open = await read("?middle=1");
  expect(open.middle?.units?.map(said)).toEqual([
    "calls 1 to 34 of 40, turn 1",
  ]);
  expect(open.end).toEqual(answer.end);
  // A denied call says why, and one that was allowed carries no reason.
  expect(answer.end[4]).toMatchObject({
    call: {
      n: 39,
      reason: "no new packages without a person",
      from: "factory",
    },
  });
  // The call that runs has what it wrote last, here and in the conversation.
  expect(answer.end[5]).toMatchObject({ call: { n: 40, output: "12 of 40" } });
  const { turns } = await json<ConversationResponse>(
    ui.server.port,
    under(`${visit}/conversation`),
  );
  expect(turns.at(-1)?.entries.at(-1)).toMatchObject({
    call: { n: 40, output: "12 of 40" },
  });
  expect(answer.end[3]).not.toHaveProperty("call.reason");
  // The card over the list counts the running turn's requests too, and lists the denied one.
  const depth = await json<TaskVisitResponse>(
    ui.server.port,
    under(`${visit}`),
  );
  expect([depth.allowed, depth.denied]).toEqual([38, 1]);
  expect(depth.permissions).toMatchObject([{ tool: "step 39" }]);
});

it("gives the calls of one turn by their places", async () => {
  const { start } = await read();
  const turn = start.flatMap((unit) => ("turn" in unit ? [unit.turn.seq] : []));
  const calls = (rest: string) =>
    json<TurnCallsResponse>(
      ui.server.port,
      under(`${visit}/calls/${turn[0]}${rest}`),
    );
  expect((await calls("?to=34")).calls).toHaveLength(34);
  const some = await calls("?from=26&to=34");
  expect(some.of).toBe(40);
  expect(some.calls.map(({ n }) => n)).toEqual([
    27, 28, 29, 30, 31, 32, 33, 34,
  ]);
  const none = await http(ui.server.port, under(`${visit}/calls/999999`));
  expect(none.status).toBe(404);
});

it("narrows to the calls, and lists the whole task", async () => {
  const calls = await read("?kind=permissions&middle=1");
  expect(calls.total).toBe(40);
  expect(calls.start.map(said)).toEqual(["call 1", "call 2"]);
  expect(calls.middle?.units?.map(said)).toEqual([
    "calls 3 to 34 of 40, turn 1",
  ]);
  const all = await read("", "all");
  expect(all.total).toBeGreaterThan(42);
  expect(all.end.at(-1)).toMatchObject({ call: { n: 40 } });
  expect((await http(ui.server.port, under("99/activity"))).status).toBe(404);
});

it("tells the pages when a running turn's record changes", async () => {
  let text = "";
  const { port } = ui.server;
  const stream = get({ host: "127.0.0.1", port, path: "/api/live" }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      text += chunk;
    });
  });
  // The test ends the stream itself.
  stream.on("error", () => undefined);
  await vi.waitFor(() => expect(text).toContain("event: hello"));
  store((s) => {
    const records = s.liveTurns(task);
    const turn = records.find(({ runner }) => runner === RUNNER);
    if (turn === undefined) throw new Error("no turn is recorded");
    // The fixture's runner that died left a record too.
    const newest = Math.max(...records.map(({ updatedAt }) => updatedAt));
    expect(s.putLiveTurn({ ...turn, updatedAt: newest + 2000 })).toBe(true);
  });
  await vi.waitFor(() => expect(text).toContain("event: turn\n"), 5000);
  expect(text).toMatch(
    new RegExp(
      `event: turn\\ndata: \\{"factoryId":"[^"]+","taskId":"${task}"\\}`,
    ),
  );
  stream.destroy();
});

it("keeps the calls a killed runner recorded, as no running turn", async () => {
  store((s) => s.renewLease(task, RUNNER, 0));
  const answer = await read();
  expect(answer.live).toBe(false);
  expect(answer.start.map(said)[1]).toBe("turn 1, 40 calls");
  // Nothing runs any more, so nothing is the newest output.
  expect(answer.end.at(-1)).not.toHaveProperty("call.output");
});

it("lists each call once when the turn has ended, each that was asked for with its event", async () => {
  const before = await read("?middle=1");
  // The runner stores the turn, forgets its record and appends the turn's events in one step.
  const decided = store((s) => {
    const record = s.liveTurns(task).find(({ runner }) => runner === RUNNER);
    const started = s.events(task).findLast((e) => e.type === "turn.started");
    if (record === undefined || started === undefined)
      throw new Error("no turn is recorded");
    const sessionKey = String(started.payload["sessionKey"]);
    s.insertTurn({
      taskId: task,
      sessionKey,
      kind: "stage",
      prompt: "",
      text: "",
      toolCalls: record.toolCalls,
      resumed: false,
    });
    s.clearLiveTurn(task, record.sessionKey, RUNNER);
    const asked = record.toolCalls.filter((c) => c.permission !== undefined);
    return s
      .append(
        task,
        [
          {
            type: "turn.completed" as const,
            payload: {
              kind: "stage" as const,
              sessionKey,
              attempt: 1,
              prompt: s.putText("Go on."),
              reply: s.putText("Done."),
              toolCalls: record.toolCalls.length,
            },
          },
          ...asked.map(({ title, kind, permission = "allowed" }) => ({
            type: "permission.decided" as const,
            payload: { tool: title, toolKind: kind, decision: permission },
          })),
        ],
        { runId: started.runId },
      )
      .filter((e) => e.type === "permission.decided")
      .map((e) => e.id);
  });
  expect(decided).toHaveLength(39);

  const after = await read("?middle=1");
  expect(after.live).toBe(false);
  // The stored events are the rows that were there: none is added and none is lost.
  expect(after.total).toBe(before.total);
  expect(after.counts).toEqual(before.counts);
  expect(after.start.map(said)).toEqual(before.start.map(said));
  expect(after.end.map(said)).toEqual(before.end.map(said));
  const turn = after.start.flatMap((unit) =>
    "turn" in unit ? [unit.turn] : [],
  )[0];
  expect(turn?.endedAt).toBeDefined();
  const { calls } = await json<TurnCallsResponse>(
    ui.server.port,
    under(`${visit}/calls/${turn?.seq}?to=40`),
  );
  expect(calls.map(({ n }) => n)).toEqual(
    Array.from({ length: 40 }, (_, at) => at + 1),
  );
  // The call the agent did not ask for has no event; the others have theirs, in order.
  expect(
    calls.flatMap(({ event }) => (event === undefined ? [] : [event])),
  ).toEqual(decided);
  expect(calls[39]?.event).toBeUndefined();
  // An address that names one of those events finds its call.
  const of = await json<VisitOfEventResponse>(
    ui.server.port,
    under(`of/${decided[38]}`),
  );
  expect(of).toMatchObject({ n: visit, call: { turn: turn?.seq, n: 39 } });
});
