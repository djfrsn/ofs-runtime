// @module-tag data
/** `ofs trace` on tasks of a small factory: a gate, a task from before, a running one, the days kept. */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentDriver } from "../../src/model/types.js";
import { registerFactory } from "../../src/registry/registry.js";
import { recordedOf } from "../../src/telemetry/read.js";
import { DAY_MS, TelemetryStore } from "../../src/telemetry/store.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { inside, traceIn } from "./helpers.js";

const temp = useTemp();

async function setup(factoryExtra = "") {
  const home = temp("home");
  const dir = writeFactory(temp("factory"), {
    name: "sample",
    repositories: [],
    factoryExtra,
  });
  const { factory: entry } = await registerFactory(dir, {
    env: personEnv({ OFS_HOME: home }),
  });
  const { factory: agent } = fakeDrivers();
  const ofs = (args: string[], driverFactory = agent) =>
    cli(args, { home, cwd: dir, driverFactory });
  return { home, entry, file: join(home, "telemetry.db"), ofs, agent };
}

describe("ofs trace", () => {
  it("shows a task that waits for a person, and all of it once it has ended", async () => {
    const t = await setup();
    const run = await t.ofs(["run", "Change it"]);
    const id = taskIdFrom(run.out);
    const waiting = await traceIn(t.home, id);
    expect(waiting.state).toBe("running");
    expect(waiting.owners.person).toBeGreaterThan(0);
    const gate = present(
      waiting.spans.find(({ name }) => name === "gate"),
      "the gate",
    );
    expect(gate).toMatchObject({ layer: "factory", facts: { gate: "ship" } });
    expect(gate.durationMs).toBeUndefined();
    const { out } = await t.ofs(["trace", id]);
    expect(out).toMatch(/^task t-\w+: not ended, .+ so far\n {2}agent /);
    expect(out).toMatch(/gate ship: .+, open\n/);

    const end = await t.ofs(["answer", gateIdFrom(run.out), "approve"]);
    expect(end.out).toContain("completed");
    const trace = await traceIn(t.home, id);
    expect(trace.state).toBe("completed");
    expect(trace.withoutDetail).toEqual([]);
    const checked = present(
      trace.spans.find(({ facts }) => facts?.["phase"] === "checks"),
      "the step of the checks",
    );
    // The check is the log's and what follows it the runtime's, in one step.
    expect(inside(trace, checked.id)).toEqual(
      expect.arrayContaining(["check", "stage.leave"]),
    );
  });

  it("lists the largest first, says how many it left out, and has all in the JSON", async () => {
    const t = await setup();
    const id = taskIdFrom((await t.ofs(["run", "Change it"])).out);
    const trace = await traceIn(t.home, id);
    const stage = present(
      trace.spans.find(({ name }) => name === "stage"),
      "the stage",
    );
    const { out } = await t.ofs(["trace", id]);
    const all = inside(trace, stage.id).length;
    expect(all).toBeGreaterThan(6);
    const within = out.slice(out.indexOf("  stage implement #1")).split("\n");
    const direct = within.filter((line) => /^ {4}\S/.test(line));
    const left = /\((\d+) shorter: --json\)/.exec(direct.at(-1) ?? "")?.[1];
    expect(direct.length - 1 + Number(left)).toBe(all);
  });

  it("lists what was cut inside a step that is too short to be listed itself", async () => {
    const t = await setup();
    const id = taskIdFrom((await t.ofs(["run", "Change it", "--detach"])).out);
    const now = Date.now();
    const span = {
      factory: t.entry.id,
      task: id,
      process: "gone",
      feature: "task" as const,
      startedAt: now,
    };
    const ended = { ...span, name: "step.run" as const, end: "ok" as const };
    const store = new TelemetryStore(t.home);
    store.write({ id: "gone", pid: DEAD_PID }, now, {
      spans: [
        ...[1, 2, 3, 4, 5, 6].map((n) => ({
          ...ended,
          id: `long${n}`,
          durationMs: 100 + n,
        })),
        { ...ended, id: "short", durationMs: 0 },
        { ...span, id: "cut", parent: "short", name: "git.commit" as const },
      ],
      counts: [],
      dropped: 0,
    });
    store.close();
    const { out } = await t.ofs(["trace", id]);
    expect(out).toMatch(
      / {4}step\.run: 0 ms\n {6}git\.commit: .+, interrupted/,
    );
    expect(out).toMatch(/\(\d shorter: --json\)/);
  });

  it("tells a task from before anything was recorded by its log, and says what is missing (AC4)", async () => {
    const t = await setup();
    const run = await t.ofs(["run", "Change it"]);
    const id = taskIdFrom(run.out);
    await t.ofs(["answer", gateIdFrom(run.out), "approve"]);
    rmSync(t.file);
    const trace = await traceIn(t.home, id);
    expect(trace.owners.runtime).toBe(0);
    const stages = trace.spans.filter(({ name }) => name === "stage");
    expect(stages).toHaveLength(2);
    for (const stage of stages) expect(trace.withoutDetail).toContain(stage.id);
    const names = new Set(trace.spans.map(({ name }) => name));
    for (const name of ["stage", "turn", "check", "gate"])
      expect(names).toContain(name);
    const { out } = await t.ofs(["trace", id]);
    expect(out).toContain("what the runtime did is not recorded for this task");
    expect(out).toMatch(/stage implement #1: .+, runtime detail not recorded/);
  });

  it("misses nothing of a task that no runner has taken yet", async () => {
    const t = await setup();
    const id = taskIdFrom((await t.ofs(["run", "Change it", "--detach"])).out);
    const trace = await traceIn(t.home, id);
    expect(trace.state).toBe("running");
    expect(trace.withoutDetail).toEqual([]);
    const { out } = await t.ofs(["trace", id]);
    expect(out).toContain("wait.machine");
    expect(out).not.toContain("is not recorded");
    expect(out).not.toContain("runtime detail");
  });

  it("shows the turn that runs", async () => {
    const t = await setup();
    let during: Awaited<ReturnType<typeof traceIn>> | undefined;
    let id = "";
    const run = await t.ofs(["run", "Change it"], (ctx): AgentDriver => {
      const agent = t.agent(ctx);
      return {
        runTurn: async (request) => {
          id = request.taskId;
          during ??= await traceIn(t.home, id);
          return agent.runTurn(request);
        },
        close: () => agent.close(),
      };
    });
    expect(run.err).toBe("");
    const trace = present(during, "a trace made while the turn ran");
    const turn = present(
      trace.spans.find(({ name }) => name === "turn"),
      "the turn",
    );
    expect(trace.state).toBe("running");
    expect(turn.end).toBeUndefined();
  });
});

describe("the days a factory keeps its records", () => {
  it("follows the days a factory keeps its records (AC7)", async () => {
    const t = await setup("x-ofs:\n  telemetry:\n    keepDays: 3\n");
    const now = Date.now();
    const at = { factory: t.entry.id, task: "t-aaaa" };
    const store = new TelemetryStore(t.home);
    store.write({ id: "p1", pid: process.pid }, now, {
      spans: [2, 4].map((days) => ({
        ...at,
        id: `d${days}`,
        process: "p1",
        name: "state.save" as const,
        feature: "task" as const,
        startedAt: now - days * DAY_MS,
        durationMs: 1,
        end: "ok" as const,
      })),
      counts: [],
      dropped: 0,
    });
    store.close();
    const kept = () => recordedOf(t.home, at, now).spans.map((s) => s.id);
    expect(kept()).toEqual(["d4", "d2"]);
    await t.ofs(["run", "Change it"]);
    expect(kept()).toEqual(["d2"]);
  });

  it("knows a longer number of days from the first task on", async () => {
    const t = await setup("x-ofs:\n  telemetry:\n    keepDays: 30\n");
    const id = taskIdFrom((await t.ofs(["run", "Change it"])).out);
    // Nothing worked here for 20 days: the next to record tidies before it reads any factory.
    const store = new TelemetryStore(t.home);
    store.tidy(Date.now() + 20 * DAY_MS);
    store.close();
    const at = { factory: t.entry.id, task: id };
    expect(recordedOf(t.home, at, Date.now()).spans).not.toEqual([]);
  });

  it("refuses a number of days that is none", async () => {
    const dir = writeFactory(temp("factory"), {
      name: "sample",
      repositories: [],
      factoryExtra: "x-ofs:\n  telemetry:\n    keepDays: 0\n",
    });
    const { code, out } = await cli(["validate", dir], { home: temp("home") });
    expect(code).toBe(1);
    expect(out).toContain("keepDays");
  });
});
