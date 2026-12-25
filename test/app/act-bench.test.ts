/**
 * Starting, hurrying and cancelling a benchmark run through the server (`POST /api/act/bench/…`),
 * and the reads of a queued run: the plan, how it stands, each trial, the cost and the estimate.
 * The server runs no trial: a runner the test starts does.
 */
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  BENCH_CANCEL_PATH,
  BENCH_NOW_PATH,
  BENCH_START_PATH,
  BenchActed,
} from "../../src/app/act-bench.js";
import type { BenchRunResponse } from "../../src/ui/server/api/bench-run-types.js";
import type { MeasureResponse } from "../../src/ui/server/api-types.js";
import { BESIDE } from "../helpers/beside.js";
import { benchHome } from "../runtime/bench-kit.js";
import { put } from "../runtime/bench-suite-kit.js";
import { areaTask, taskHome } from "../runtime/bench-task-kit.js";
import { useTemp } from "../runtime/helpers.js";
import {
  AGENT,
  declare,
  PERSON,
  refusal,
  room,
  type Room,
  type Sent,
} from "./act-helpers.js";

const temp = useTemp("file");

const acted = (sent: Sent) => {
  expect(sent.status, sent.body).toBe(200);
  return BenchActed.parse(JSON.parse(sent.body));
};

async function detail(r: Room, runId: string): Promise<BenchRunResponse> {
  const sent = await r.get(`/api/bench-run?run=${runId}`);
  expect(sent.status, sent.body).toBe(200);
  return JSON.parse(sent.body);
}

async function rows(r: Room, factory: string) {
  const sent = await r.get(`/api/measure?factory=${factory}`);
  const { runs }: MeasureResponse = JSON.parse(sent.body);
  return runs;
}

describe("a benchmark run started from the page", BESIDE, () => {
  it("is queued as the person of the page, and the server runs no trial of it", async () => {
    const bench = await benchHome(temp);
    const r = await room(bench.home);
    const { run, runnerAlive } = acted(
      await r.act(BENCH_START_PATH, {
        factory: bench.entry.id,
        suite: "core",
        name: "Which model",
        configurations: ["small"],
      }),
    );
    expect(run).toMatchObject({ state: "queued", now: false });
    expect(runnerAlive).toBe(false);
    expect(await detail(r, run.id)).toMatchObject({
      state: "queued",
      queuedBy: { kind: "person", name: "sam", via: "control-room" },
      plan: { name: "Which model", trials: 3, kind: "comparison" },
      costUsd: null,
    });
    expect(bench.asked).toEqual([]);

    const hurried = await r.act(BENCH_NOW_PATH, { run: run.id });
    expect(acted(hurried).run).toMatchObject({ state: "queued", now: true });
    const cancelled = await r.act(BENCH_CANCEL_PATH, { run: run.id });
    expect(acted(cancelled).run.state).toBe("cancelled");
    const again = await r.act(BENCH_CANCEL_PATH, { run: run.id });
    expect(again.status).toBe(409);
    expect(refusal(again)).toEqual({
      error: `benchmark run ${run.id} is over: it was cancelled`,
      command: `ofs bench cancel ${run.id}`,
    });
  });

  it.each([
    ["10 tasks", { tasks: 10 }, {}],
    ["2 trials", {}, { trials: 2 }],
  ])(
    "is refused for %s, with the least size and the reason",
    async (_, home, ask) => {
      const bench = await benchHome(temp, { checked: false, ...home });
      const r = await room(bench.home);
      const sent = await r.act(BENCH_START_PATH, {
        factory: bench.entry.id,
        suite: "core",
        ...ask,
      });
      expect(sent.status).toBe(422);
      const { error, command } = refusal(sent);
      expect(error).toContain("at least 20 tasks and 3 trials");
      expect(error).toContain("cannot tell a better configuration from chance");
      expect(command).toContain(`ofs bench core --factory ${bench.entry.id}`);
      expect(await rows(r, bench.entry.id)).toEqual([]);
    },
  );

  it("is refused for a delegate, whatever it may do at gates, and for an agent's session; so are the other acts", async () => {
    const bench = await benchHome(temp);
    declare(bench.home, {
      "foreman-bot": { gates: [{ factory: bench.entry.id, gate: "ship" }] },
    });
    const runId = await bench.queue();
    const acts: [path: string, body: object][] = [
      [BENCH_START_PATH, { factory: bench.entry.id, suite: "core" }],
      [BENCH_NOW_PATH, { run: runId }],
      [BENCH_CANCEL_PATH, { run: runId }],
    ];
    const person = await room(bench.home, PERSON);
    const { token = "" } = await person.session();
    const delegate = await room(bench.home, AGENT);
    expect((await delegate.session()).acts.kind).toBe("delegate");
    const agent = await room(bench.home, { CLAUDECODE: "1" });
    expect((await agent.session()).acts.kind).toBe("none");
    for (const [path, body] of acts) {
      const refused = await delegate.act(path, body);
      expect(refused.status, path).toBe(403);
      expect(refusal(refused).error).toMatch(
        /^foreman-bot is a delegate, and only a person /,
      );
      expect((await agent.act(path, body)).status, path).toBe(403);
      // A token of another server's start opens nothing either.
      expect((await agent.act(path, body, token)).status, path).toBe(403);
    }
    expect(
      (await rows(person, bench.entry.id)).filter(
        ({ state }) => state === "queued",
      ),
    ).toHaveLength(1);
    expect(bench.state(runId)).toMatchObject({ status: "queued", now: false });
  });

  it("is refused for what is not there, and for a body that is no such act", async () => {
    const bench = await benchHome(temp);
    const r = await room(bench.home);
    const suite = { factory: bench.entry.id, suite: "core" };
    const cases: [path: string, body: object, status: number][] = [
      [BENCH_START_PATH, { ...suite, factory: "nope-00000000" }, 404],
      [BENCH_START_PATH, { ...suite, suite: "nope" }, 422],
      [BENCH_START_PATH, { ...suite, branch: "nowhere" }, 422],
      [BENCH_START_PATH, { ...suite, commit: "abc" }, 400],
      [BENCH_NOW_PATH, { run: "b-zzzzzz" }, 404],
      [BENCH_CANCEL_PATH, { run: "../x" }, 400],
    ];
    for (const [path, body, status] of cases) {
      const sent = await r.act(path, body);
      expect(sent.status, `${JSON.stringify(body)}: ${sent.body}`).toBe(status);
    }
    expect((await r.get("/api/bench-run?run=b-zzzzzz")).status).toBe(404);
    expect((await r.get("/api/bench-run?run=../x")).status).toBe(400);
  });
});

describe("the reads of a queued run", BESIDE, () => {
  it("give each trial's state, the cost so far and what is left, and no run that goes on or was cancelled is a problem", async () => {
    const bench = await benchHome(temp, { places: 2 });
    const r = await room(bench.home);
    const runId = await bench.queue();
    const runner = bench.start();
    await vi.waitFor(() => expect(bench.turns).toHaveLength(2), {
      timeout: 20_000,
    });
    bench.endAll();
    await vi.waitFor(
      async () => {
        const run = await detail(r, runId);
        expect(run.trials.map(({ state }) => state).slice(0, 5)).toEqual([
          "ended",
          "ended",
          "running",
          "running",
          "waiting",
        ]);
      },
      { timeout: 20_000 },
    );
    const run = await detail(r, runId);
    expect(run).toMatchObject({ state: "running", costUsd: 1, cut: 0 });
    expect(run.trials).toHaveLength(120);
    expect(run.trials[0]).toMatchObject({
      configuration: "small",
      task: "t01",
      trial: 1,
      outcome: "pass",
      costUsd: 0.5,
      durationMs: expect.any(Number),
    });
    expect(run.estimate).toMatchObject({ costUsd: 59, onTop: [] });
    const [going] = await rows(r, bench.entry.id);
    expect(going).toMatchObject({ runId, state: "running", trials: 120 });
    expect(going?.problem).toBeUndefined();

    await r.act(BENCH_CANCEL_PATH, { run: runId });
    expect((await detail(r, runId)).state).toBe("cancelling");
    bench.endAll();
    await vi.waitFor(
      async () => expect((await detail(r, runId)).state).toBe("cancelled"),
      { timeout: 20_000 },
    );
    await runner.stop();
    const [ended] = await rows(r, bench.entry.id);
    expect(ended).toMatchObject({ state: "cancelled", costUsd: 2 });
    expect(ended?.problem).toBeUndefined();
  });

  it("name a configuration that never ran as coming on top, without a number", async () => {
    const bench = await benchHome(temp, { places: 8 });
    bench.auto.on = true;
    await bench.queue("--configuration", "small", "--trials", "1");
    await bench.start({ drain: true }).ended;
    const r = await room(bench.home);
    const { estimate } = await detail(r, await bench.queue());
    expect(estimate).toMatchObject({ costUsd: 30, onTop: ["large"] });
    expect(
      estimate.configurations.map(({ costUsd, left }) => [left, costUsd]),
    ).toEqual([
      [60, 30],
      [60, null],
    ]);
  });

  it("still say that a report of an earlier version cannot be read", async () => {
    const bench = await benchHome(temp, { checked: false });
    put(
      join(
        bench.home,
        "factories",
        bench.entry.id,
        "bench/runs/b-broken/report.json",
      ),
      "{",
    );
    const r = await room(bench.home);
    const [row] = await rows(r, bench.entry.id);
    expect(row?.problem).toContain("cannot be read");
    expect(row?.state).toBeUndefined();
  });
});

type TaskRead = NonNullable<MeasureResponse["suites"]>[number]["tasks"][number];

const states = (task: TaskRead | undefined) =>
  task?.state?.checks.map(({ check, state }) => [check, state]);

describe("the read of a suite's tasks", () => {
  it("gives each task's checks, what a model found, and who wrote the original", async () => {
    const home = await taskHome(temp);
    home.add(areaTask());
    home.reader.says = {
      examAsks: [`a message in ${home.home}/copy`],
      requestAsks: [],
    };
    const read = async () => {
      const r = await room(home.home);
      const sent = await r.get(`/api/measure?factory=${home.entry.id}`);
      const { suites = [] }: MeasureResponse = JSON.parse(sent.body);
      return suites[0]?.tasks[0];
    };
    const before = await read();
    expect(before).toMatchObject({ slug: "area", author: { kind: "person" } });
    expect(states(before)?.every(([, state]) => state === "open")).toBe(true);

    const checked = await home.ofs(["bench", "check", "past"]);
    expect(checked.code, checked.err).toBe(0);
    const after = await read();
    expect(states(after)).toEqual([
      ["names", "passed"],
      ["exam", "passed"],
      ["faults", "passed"],
      ["request", "decide"],
      ["trial", "open"],
    ]);
    // No folder of this machine goes to the page, whatever a model wrote.
    expect(after?.state?.gaps?.examAsks).toEqual([
      "a message in $OFS_HOME/copy",
    ]);
  });
});
