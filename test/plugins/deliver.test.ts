/**
 * Deliveries, end to end (docs/plugins.md, "Deliveries"): a task run by `ofs start` with the
 * scripted agent, in a scratch home, with real plugin processes: the example written with the SDK,
 * and one plugin for each way to go wrong. Nothing here asserts a time: that a plugin costs a task
 * nothing is shown by the task's log, which is the same with a plugin that hangs or crashes as with
 * none, and by the task having ended while such a plugin had not answered.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PLUGIN_LIMITS } from "../../src/plugins/connection.js";
import { readRecords } from "../../src/plugins/extension-store.js";
import { DeliveryPump } from "../../src/plugins/pump.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { BESIDE } from "../helpers/beside.js";
import { gone, pidWritten } from "../helpers/pid-file.js";
import {
  cli,
  fakeDrivers,
  parseJson,
  present,
  useTemp,
} from "../runtime/helpers.js";
import {
  builtExample,
  deliveries,
  FIELDS,
  logOf,
  newHome as homeIn,
  plugin,
  published,
  records,
  runTask,
  withPlugin,
} from "./deliver-helpers.js";
import { writePlugin } from "./helpers.js";

const temp = useTemp("file");
const newHome = () => homeIn(temp);

describe("the example plugin", BESIDE, () => {
  it("is delivered the events it subscribed to, and its observation is kept", async () => {
    const at = await newHome();
    const folder = await builtExample(temp, "hello");
    const installed = await at.ofs(["plugin", "install", folder]);
    expect(installed).toContain(
      "subscribes to: task.ended@1, gate.opened@0 (experimental: may change or go in any release)",
    );
    const enabled = await at.ofs([
      "plugin",
      "enable",
      "example.hello",
      "--factory",
      "deliveries",
    ]);
    expect(enabled).toContain("subscribes to: task.ended@1, gate.opened@0");
    const { taskId } = await runTask(at);

    const ended = present(
      published(at).find((e) => e.event.type === "task.ended"),
      "the task's end",
    ).event;
    const stored = readRecords(at.factory.id, { task: taskId }, at.env);
    expect(new Set(stored.map(({ plugin: of }) => of))).toEqual(
      new Set(["example.hello"]),
    );
    const kept = stored.map(({ record }) => record);
    const about = { task: taskId, time: ended.time };
    // Of the share it said at the gate that it is not known yet; the end replaced that.
    expect(new Set(kept)).toEqual(
      new Set([
        {
          record: "measure",
          measure: "example.hello/completed",
          ...about,
          value: 1,
        },
        {
          record: "measure",
          measure: "example.hello/greeted",
          ...about,
          value: 1,
        },
        {
          record: "observation",
          id: ended.id,
          ...about,
          kind: "hello.ended",
          status: "good",
          text: "hello from deliveries: the task completed",
        },
      ]),
    );
    // The gate that opened and the end; the other three types it did not ask for.
    expect((await deliveries(at))["example.hello"]).toMatchObject({
      delivered: 2,
      failures: 0,
    });
    const doctor = await at.ofs(["plugin", "doctor"]);
    expect(doctor).toMatch(
      /deliveries: 2 events delivered, the last at \S+ answered in \d+ ms\n {4}job greet: last run at \S+ worked, in \d+ ms; due at \S+\n {4}waiting to be delivered: 0 events/,
    );
    expect(await at.ofs(["plugin", "list"])).toContain(
      "deliveries for deliveries: 2 events delivered",
    );

    // Uninstalling keeps what it stored; --purge removes it, also afterwards.
    const uninstall = ["plugin", "uninstall", "example.hello"];
    expect(await at.ofs(uninstall)).toContain("the records it stored are kept");
    // The observation, a value of each measure, and the greeting of its job.
    expect(readRecords(at.factory.id, {}, at.env)).toHaveLength(4);
    expect(await at.ofs([...uninstall, "--purge"])).toContain(
      "example.hello is not installed; removed the 4 records it stored",
    );
    expect(readRecords(at.factory.id, {}, at.env)).toEqual([]);
    expect(readRecords("no-such-factory", {}, at.env)).toEqual([]);
    // An id that is neither installed nor remembered is unknown, as before.
    const typo = await cli(
      ["plugin", "uninstall", "example.helo", "--purge"],
      at,
    );
    expect(typo.code).toBe(2);
    expect(typo.err).toContain("no plugin with the id example.helo");
  });
});

describe("deliveries", BESIDE, () => {
  it("catch a plugin up that was not there, in the order of the log, a batch at a time, each event once", async () => {
    const at = await newHome();
    const file = join(temp("seen"), "deliveries");
    await runTask(at);
    await withPlugin(
      at,
      "example.recorder",
      plugin(`${records(file)} return {};`),
    );
    await at.ofs(["start", "--drain"], { batch: 3 });
    const batches = readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((line) => parseJson(z.array(z.string()), line));
    const ids = published(at).map((e) => e.event.id);
    expect(ids.map((id) => id.split("/")[0])).toEqual([
      "task.created",
      "gate.opened",
      "gate.answered",
      "task.ended",
    ]);
    expect(batches).toEqual([ids.slice(0, 3), ids.slice(3)]);
    expect((await deliveries(at))["example.recorder"]).toMatchObject({
      delivered: ids.length,
    });
    // Nothing is new, so the next runner starts no plugin.
    await at.ofs(["start", "--drain"]);
    expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(2);
  });

  it("are given again, from the same event, to a plugin that crashed before it answered", async () => {
    const at = await newHome();
    const file = join(temp("seen"), "deliveries");
    await at.ofs(["run", "some work", "--detach"]);
    await at.ofs(["start", "--drain"]);
    const once = `if (!existsSync(${JSON.stringify(`${file}.crashed`)})) { writeFileSync(${JSON.stringify(`${file}.crashed`)}, ""); process.exit(3); }`;
    await withPlugin(
      at,
      "example.recorder",
      plugin(`${records(file)} ${once} return {};`),
    );
    await at.ofs(["start", "--drain"], { backoffMs: 0 });
    const [first, again, ...more] = readFileSync(file, "utf8")
      .trim()
      .split("\n");
    expect(again).toBe(first);
    expect(more).toEqual([]);
    expect((await deliveries(at))["example.recorder"]).toMatchObject({
      delivered: 2,
      failures: 0,
      lastError: "ended with exit code 3 before the host was done with it",
    });
  });

  it("leave a task's log as it is without plugins when one hangs and one crashes, and pause them", async () => {
    const plain = await newHome();
    await runTask(plain);
    expect(existsSync(join(plain.home, "plugins"))).toBe(false);

    const at = await newHome();
    const file = join(temp("seen"), "deliveries");
    await withPlugin(at, "example.a-hangs", plugin("return undefined;"));
    await withPlugin(at, "example.b-crashes", plugin("process.exit(3);"));
    await withPlugin(
      at,
      "example.c-works",
      plugin(`${records(file)} return {};`),
    );
    const { taskId, out } = await runTask(at, {
      failures: 2,
      backoffMs: 0,
      answerMs: 1500,
    });
    expect(logOf(at)).toEqual(logOf(plain));

    // The task ended while neither had answered one event; the plugin beside them got them all.
    const state = await deliveries(at);
    expect(state["example.a-hangs"]).toMatchObject({
      delivered: 0,
      failures: 2,
      pausedAt: expect.any(String),
      lastError: "did not answer events.deliver within 1500 ms",
    });
    expect(state["example.b-crashes"]).toMatchObject({
      delivered: 0,
      failures: 2,
      lastError: "ended with exit code 3 before the host was done with it",
    });
    expect(state["example.c-works"]).toMatchObject({
      delivered: 4,
      failures: 0,
    });
    // Said once by the runner, and by list and doctor for as long as it lasts.
    expect(out).toContain(
      `plugin example.a-hangs is paused for deliveries after 2 failures in a row: did not answer events.deliver within 1500 ms; see: ofs plugin doctor example.a-hangs; resume with: ofs plugin enable example.a-hangs --factory ${at.factory.id}`,
    );
    expect(out.indexOf(`deliveries ${taskId} waiting_gate`)).toBeLessThan(
      out.indexOf("plugin example.a-hangs is paused"),
    );
    expect(await at.ofs(["plugin", "list"])).toMatch(
      /deliveries for deliveries: PAUSED since \S+ after 2 failures in a row: did not answer/,
    );
    const doctor = await cli(["plugin", "doctor", "example.a-hangs"], at);
    expect(doctor.code).toBe(1);
    expect(doctor.out).toContain("waiting to be delivered: 4 events");

    // A paused plugin is not started again, until a person enables it again.
    await at.ofs(["start", "--drain"]);
    expect((await deliveries(at))["example.a-hangs"]?.failures).toBe(2);
    await at.ofs([
      "plugin",
      "enable",
      "example.a-hangs",
      "--factory",
      "deliveries",
    ]);
    expect((await deliveries(at))["example.a-hangs"]).toMatchObject({
      failures: 0,
      lastError: "did not answer events.deliver within 1500 ms",
    });
    expect((await deliveries(at))["example.a-hangs"]?.pausedAt).toBeUndefined();
  });
});

// It counts the signal handlers of the process, so no other test runs beside it.
describe("a runner that is stopped", () => {
  it("ends a plugin that has not answered, counts nothing against it and leaves the events due", async () => {
    const at = await newHome();
    const folder = temp("p");
    const pid = join(folder, "pid");
    // Never answers, and goes on when its input is closed: only a kill ends it.
    const hangs = `writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setInterval(() => undefined, 1000); return undefined;`;
    writePlugin(folder, "example.hangs", plugin(hangs), FIELDS);
    await at.ofs(["plugin", "link", folder]);
    await at.ofs([
      "plugin",
      "enable",
      "example.hangs",
      "--factory",
      "deliveries",
    ]);
    await at.ofs(["run", "some work", "--detach"]);

    const runtime = openRuntime({
      env: at.env,
      pollMs: 10,
      driverFactory: fakeDrivers().factory,
    });
    const stop = new AbortController();
    const lines: string[] = [];
    const handlers = process.listenerCount("SIGINT");
    try {
      const loop = runStartLoop(runtime, {
        signal: stop.signal,
        log: (line) => lines.push(line),
        deliveries: (log, wake) =>
          new DeliveryPump({
            env: at.env,
            log,
            wake,
            limits: { ...PLUGIN_LIMITS, graceMs: 200 },
          }),
      });
      const started = await pidWritten(pid);
      // The process's own signals stay the runner's: a plugin adds no handler to them.
      expect(process.listenerCount("SIGINT")).toBe(handlers);
      stop.abort();
      await loop;
      expect(await gone(started)).toBe(true);
    } finally {
      await runtime.close();
    }
    expect(lines.join("\n")).not.toContain("plugin");
    expect((await deliveries(at))["example.hangs"]).toEqual({
      delivered: 0,
      failures: 0,
    });
    const doctor = await cli(["plugin", "doctor", "--json"], at);
    // The task's creation, and its gate if the runner got that far.
    expect(doctor.out).toMatch(/"waiting": [12]\b/);
  });
});
