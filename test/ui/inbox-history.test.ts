/**
 * The history of answered gates (`GET /api/inbox` with `factory`, `gate`, `by`, `started` and
 * `days`): what each narrows, that the total and the pages are of what is left, and who answered,
 * said in one word that never calls a script's answer a person's.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AnsweredGateView } from "../../src/ui/server/api-types.js";
import {
  answerDirection,
  type DirectionEvent,
  historyQuery,
  inHistory,
  startedTask,
  whoAnswered,
} from "../../src/ui/server/api/inbox-history.js";
import type {
  HistoryGateView,
  InboxHistoryResponse,
} from "../../src/ui/server/api/inbox-history-types.js";
import {
  FIXTURE_HOOK_MS,
  type Fixture,
  http,
  idOf,
  json,
  makeFixture,
  type Running,
  serve,
} from "./helpers.js";

const GATE: AnsweredGateView = {
  factory: { id: "f", name: "factory" },
  id: "g",
  taskId: "t",
  taskTitle: "A task",
  stage: "plan",
  gate: "ship",
  question: "Ship it?",
  expectedOutputs: "",
  openedAt: "2026-03-01T10:00:00.000Z",
  answeredAt: "2026-03-01T11:00:00.000Z",
};

const person = { kind: "person", name: "alex", via: "cli" } as const;

describe("who answered a gate", () => {
  it.each([
    [
      "a person at a terminal",
      { by: "human", interactive: true, actor: person },
      { kind: "person", name: "alex", via: "cli" },
    ],
    [
      "a person's name on an answer that was not typed",
      { by: "human", interactive: false, actor: person },
      { kind: "script", name: "alex", via: "cli" },
    ],
    [
      "a person's click in the control room, which is no typed answer",
      {
        by: "human",
        channel: "control-room",
        interactive: false,
        actor: { kind: "person", name: "alex", via: "control-room" },
      },
      { kind: "person", name: "alex", via: "control-room" },
    ],
    [
      "a person's name on a scripted channel",
      { by: "human", channel: "ci-runner", interactive: true, actor: person },
      { kind: "script", name: "alex", via: "cli" },
    ],
    [
      "a delegate",
      {
        by: "delegate",
        delegate: "release-bot",
        actor: { kind: "delegate", name: "release-bot", via: "cli" },
      },
      { kind: "delegate", name: "release-bot", via: "cli" },
    ],
    [
      "the runtime, for a benchmark's script",
      {
        by: "benchmark",
        actor: { kind: "runtime", name: "runtime", via: "runtime" },
      },
      { kind: "runtime", name: "runtime", via: "runtime" },
    ],
    [
      "an agent in its own shell",
      { by: "human", actor: { kind: "agent", name: "agent", via: "mcp" } },
      { kind: "agent", name: "agent", via: "mcp" },
    ],
    [
      "a delegate of a log without actors",
      { by: "delegate", delegate: "release-bot" },
      { kind: "delegate", name: "release-bot" },
    ],
    ["a delegate nobody named", { by: "delegate" }, { kind: "delegate" }],
    [
      "an old log, typed at a terminal",
      { by: "human", channel: "cli", interactive: true },
      { kind: "person", name: "human" },
    ],
    [
      "an old log, not typed",
      { by: "human", channel: "cli", interactive: false },
      { kind: "script", name: "human" },
    ],
    [
      "an old log of a test operator",
      { by: "test-operator", channel: "cli" },
      { kind: "script", name: "test-operator" },
    ],
    [
      "an old log that does not say how",
      { by: "human", channel: "cli" },
      { kind: "unconfirmed", name: "human" },
    ],
    ["a log that says nothing", {}, { kind: "unrecorded" }],
  ] as const)("%s", (_, said, who) => {
    expect(whoAnswered({ ...GATE, ...said })).toEqual(who);
  });
});

const GATE_AT = { id: "g-1", stage: "review", gate: "ship" };
const AFTER = ["review/ship"];

const answerAt = (seq: number): DirectionEvent => ({
  type: "gate.answered",
  seq,
  payload: { gateId: "g-1" },
});
const edgeAt = (
  seq: number,
  from: string,
  kickback: boolean,
  afterGates?: string[],
): DirectionEvent => ({
  type: "edge.chosen",
  seq,
  payload:
    afterGates === undefined
      ? { from, kickback }
      : { from, kickback, afterGates },
});

describe("where an answer sent its task", () => {
  it("is what the first edge out of the gate's stage after the answer says", () => {
    expect(
      answerDirection(
        [answerAt(1), edgeAt(2, "review", false, AFTER)],
        GATE_AT,
      ),
    ).toBe("on");
    expect(
      answerDirection([answerAt(1), edgeAt(2, "review", true, AFTER)], GATE_AT),
    ).toBe("back");
    // An edge of another stage between the two, and an earlier edge of this one, say nothing.
    expect(
      answerDirection(
        [
          edgeAt(1, "review", true, AFTER),
          answerAt(2),
          edgeAt(3, "build", true),
          edgeAt(4, "review", false, AFTER),
        ],
        GATE_AT,
      ),
    ).toBe("on");
  });

  it("is not said where the log has no edge that follows the answer", () => {
    expect(answerDirection([answerAt(1)], GATE_AT)).toBeUndefined();
    expect(
      answerDirection([edgeAt(1, "review", true, AFTER)], GATE_AT),
    ).toBeUndefined();
    expect(
      answerDirection([answerAt(1), edgeAt(2, "review", true)], GATE_AT),
    ).toBeUndefined();
    expect(
      answerDirection(
        [answerAt(1), edgeAt(2, "review", true, ["review/other"])],
        GATE_AT,
      ),
    ).toBeUndefined();
  });
});

describe("who started a task", () => {
  it("is the actor on its first event, and nobody where that has none", () => {
    const agent = { kind: "agent", name: "agent", via: "mcp" } as const;
    expect(startedTask([{ payload: { actor: agent } }])).toEqual(agent);
    expect(startedTask([{ payload: {} }])).toBeUndefined();
    expect(startedTask([])).toBeUndefined();
  });
});

const ask = (search: string) =>
  historyQuery(new URL(`http://control-room.invalid/api/inbox${search}`));

describe("what the address asks for", () => {
  it("reads each filter, and nothing where none is set or one is empty", () => {
    expect(ask("")).toEqual({});
    expect(ask("?factory=&gate=&by=&started=&days=")).toEqual({});
    expect(ask("?days=0")).toEqual({});
    expect(
      ask("?factory=f-1&gate=ship&by=script&started=by:nightly&days=90"),
    ).toEqual({
      factory: "f-1",
      gate: "ship",
      by: "script",
      started: "by:nightly",
      days: 90,
    });
    expect(ask("?days=999999")).toEqual({ days: 3660 });
  });

  it.each([
    "?by=anyone",
    "?by=__proto__",
    "?started=someone",
    "?started=by:",
    "?days=soon",
    "?days=-1",
  ])("refuses %s", (search) => {
    expect(() => ask(search)).toThrow();
  });
});

describe("what a query leaves of the history", () => {
  const now = Date.parse("2026-03-08T15:00:00.000Z");
  const row = (more: Partial<HistoryGateView> = {}): HistoryGateView => ({
    ...GATE,
    who: { kind: "person", name: "alex" },
    startedBy: { kind: "manual" },
    ...more,
  });

  it("narrows by the gate's name, by who answered, by how the task began and by the days", () => {
    expect(inHistory(row(), {}, now)).toBe(true);
    expect(inHistory(row(), { gate: "ship" }, now)).toBe(true);
    expect(inHistory(row(), { gate: "plan" }, now)).toBe(false);
    expect(inHistory(row(), { by: "person" }, now)).toBe(true);
    expect(inHistory(row(), { by: "script" }, now)).toBe(false);
    for (const kind of ["script", "runtime", "agent"] as const)
      expect(inHistory(row({ who: { kind } }), { by: "script" }, now)).toBe(
        true,
      );
    for (const kind of ["unconfirmed", "unrecorded"] as const)
      expect(inHistory(row({ who: { kind } }), { by: "unrecorded" }, now)).toBe(
        true,
      );
    expect(inHistory(row(), { started: "manual" }, now)).toBe(true);
    expect(inHistory(row(), { started: "by:nightly" }, now)).toBe(false);
    const nightly = {
      kind: "trigger",
      automation: "nightly",
      key: "7",
    } as const;
    expect(
      inHistory(row({ startedBy: nightly }), { started: "by:nightly" }, now),
    ).toBe(true);
    // A task whose start the index does not hold is under neither.
    const { startedBy: _, ...unknown } = row();
    expect(inHistory(unknown, { started: "manual" }, now)).toBe(false);
    expect(inHistory(row(), { days: 8 }, now)).toBe(true);
    expect(inHistory(row(), { days: 7 }, now)).toBe(false);
  });

  it("has a gate without a time of its answer in no range", () => {
    const { answeredAt: _, ...untimed } = row();
    expect(inHistory(untimed, {}, now)).toBe(true);
    expect(inHistory(untimed, { days: 3660 }, now)).toBe(false);
  });
});

describe("GET /api/inbox, narrowed", () => {
  let fixture: Fixture;
  let ui: Running;
  let port: number;

  beforeAll(async () => {
    fixture = await makeFixture();
    ui = await serve(fixture);
    port = ui.server.port;
  }, FIXTURE_HOOK_MS);

  afterAll(async () => {
    await ui?.close();
    fixture?.cleanup();
  });

  const history = (search = "") =>
    json<InboxHistoryResponse>(port, `/api/inbox${search}`);
  const gates = (role: string) => idOf(fixture.manifest.gates, role);

  it("says of every answered gate who answered, and never calls a script's answer a person's", async () => {
    const { answered, answeredTotal } = await history("?answered=200");
    expect(answered).toHaveLength(answeredTotal);
    const people = answered.filter(({ who }) => who.kind === "person");
    expect(people.map(({ id }) => id)).toEqual([gates("completedShip")]);
    for (const gate of answered)
      if (gate.interactive === false) expect(gate.who.kind).not.toBe("person");
    expect(
      answered.every(({ startedBy }) => startedBy?.kind === "manual"),
    ).toBe(true);
  });

  it("says where each answer sent its task, as the runtime recorded it", async () => {
    const { answered } = await history("?answered=200");
    expect(answered.length).toBeGreaterThan(0);
    for (const { choice, direction } of answered)
      expect(direction, choice).toBe(choice === "reject" ? "back" : "on");
    expect(answered.some(({ direction }) => direction === "back")).toBe(true);
  });

  // The fixture's logs carry no actor: what the two say is the same, and here it is nothing.
  it("says who started the task of an answered gate as the task's own answer does", async () => {
    const { answered } = await history("?answered=200");
    const started = await Promise.all(
      answered.map(async ({ taskId, createdBy }) => {
        const task = await json<{ createdBy?: unknown }>(
          port,
          `/api/task/${taskId}`,
        );
        return { createdBy, ofTask: task.createdBy };
      }),
    );
    for (const { createdBy, ofTask } of started)
      expect(createdBy).toEqual(ofTask);
  });

  it("has the gates of one factory alone, open and answered, and each factory's make up the whole", async () => {
    const whole = await history("?answered=200");
    let open = 0;
    let answered = 0;
    for (const { id } of Object.values(fixture.manifest.factories)) {
      const one = await history(`?answered=200&factory=${id}`);
      expect(one.open.every(({ factory }) => factory.id === id)).toBe(true);
      expect(one.answered.every(({ factory }) => factory.id === id)).toBe(true);
      expect(one.answered).toHaveLength(one.answeredTotal);
      open += one.open.length;
      answered += one.answeredTotal;
    }
    expect(open).toBe(whole.open.length);
    expect(answered).toBe(whole.answeredTotal);
    expect(whole.open.length).toBeGreaterThan(0);
  });

  it("narrows by who answered, and pages what is left", async () => {
    const people = await history("?by=person");
    expect(people.answeredTotal).toBe(1);
    const scripts = await history("?by=script&answered=3");
    expect(scripts.answeredTotal).toBe(8);
    expect(scripts.answered).toHaveLength(3);
    expect(scripts.answeredNext).toBe(3);
    const next = await history("?by=script&answered=200&offset=3");
    expect(next.answered).toHaveLength(5);
    expect(next.answeredNext).toBeUndefined();
    expect((await history("?by=delegate")).answeredTotal).toBe(0);
  });

  it("narrows by the gate, and names every gate there is to choose whatever narrows", async () => {
    const whole = await history("?answered=200");
    const names = [
      ...new Set(whole.answered.map(({ gate }) => gate)),
    ].toSorted();
    expect(whole.answeredGates).toEqual(names);
    expect(whole.answeredStarts).toEqual([]);
    let total = 0;
    for (const name of names) {
      const one = await history(
        `?answered=200&gate=${encodeURIComponent(name)}`,
      );
      expect(one.answered.every(({ gate }) => gate === name)).toBe(true);
      expect(one.answeredGates).toEqual(names);
      total += one.answeredTotal;
    }
    expect(total).toBe(whole.answeredTotal);
    expect((await history("?gate=no-such-gate")).answeredTotal).toBe(0);
  });

  it("narrows by the days since the answer, and by how the task began", async () => {
    const whole = await history("?answered=200");
    expect((await history("?days=3660")).answeredTotal).toBe(
      whole.answeredTotal,
    );
    const day = Date.parse(whole.now) - 24 * 60 * 60 * 1000;
    const within = whole.answered.filter(
      ({ answeredAt = "" }) => Date.parse(answeredAt) >= day,
    );
    expect((await history("?days=1")).answeredTotal).toBe(within.length);
    expect((await history("?started=manual")).answeredTotal).toBe(
      whole.answeredTotal,
    );
    expect((await history("?started=by:nightly")).answeredTotal).toBe(0);
  });

  it("refuses a factory that is not registered and a filter that names nothing", async () => {
    expect(
      (await http(port, "/api/inbox?factory=no-such-factory")).status,
    ).toBe(404);
    expect((await http(port, "/api/inbox?by=anyone")).status).toBe(400);
    expect((await http(port, "/api/inbox?started=someone")).status).toBe(400);
    expect((await http(port, "/api/inbox?days=soon")).status).toBe(400);
  });
});
