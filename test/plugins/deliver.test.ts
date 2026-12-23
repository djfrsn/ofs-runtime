/**
 * Deliveries, end to end (docs/plugins.md, "Deliveries"): a task run by `ofs start` with the
 * scripted agent, in a scratch home, with real plugin processes: the example written with the SDK,
 * and one plugin for each way to go wrong. Nothing here asserts a time: that a plugin costs a task
 * nothing is shown by the task's log, which is the same with a plugin that hangs or crashes as with
 * none, and by the task having ended while such a plugin had not answered.
 */
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runCli } from "../../src/cli/program.js";
import type { Json } from "../../src/model/types.js";
import { PLUGIN_LIMITS } from "../../src/plugins/connection.js";
import { DELIVERY_RULE, type DeliveryRule } from "../../src/plugins/deliver.js";
import { readRecords } from "../../src/plugins/extension-store.js";
import { PUBLISHED_TYPES } from "../../src/published/events.js";
import { readPublished } from "../../src/published/read.js";
import { readConfig } from "../../src/registry/config.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { gone, pidWritten } from "../helpers/pid-file.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { writePlugin } from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/plugins/hello", import.meta.url),
);
const SDK = fileURLToPath(
  new URL("../../src/plugins/sdk/index.ts", import.meta.url),
);
const EVERY = PUBLISHED_TYPES.map(
  (type): Record<string, Json> =>
    type === "gate.opened"
      ? { type, version: 0, experimental: true }
      : { type, version: 1 },
);
const FIELDS = {
  permissions: ["tasks:delivery", "storage:own"],
  events: EVERY,
};

/**
 * A plugin without the SDK that registers every type and answers a delivery with `deliver`, the
 * body of a function of the delivery's `events` that returns the answer.
 */
const plugin = (
  deliver: string,
) => `import { createInterface } from "node:readline";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
const deliver = (events) => { ${deliver} };
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") {
    send({ id, result: { apiVersion: 0 } });
    send({ id: "r", method: "register", params: { events: ${JSON.stringify(PUBLISHED_TYPES)}, jobs: [], views: [] } });
  } else if (method === "events.deliver") {
    const result = deliver(params.events);
    if (result !== undefined) send({ id, result });
  } else if (method === "shutdown") {
    send({ id, result: null });
    process.stdin.destroy();
  }
});
`;

/** Appends each delivery to `file` as one line: the ids of its events. */
const records = (file: string) =>
  `appendFileSync(${JSON.stringify(file)}, JSON.stringify(events.map((e) => e.id)) + "\\n");`;

interface Home {
  home: string;
  repo: string;
  env: NodeJS.ProcessEnv;
  factory: ReturnType<typeof readConfig>["factories"][number];
  /** `ofs` as a person, with short deadlines for plugins. */
  ofs(args: string[], rule?: Partial<DeliveryRule>): Promise<string>;
}

async function newHome(): Promise<Home> {
  const home = temp("home");
  const folder = writeFactory(temp("factory"), {
    name: "deliveries",
    repositories: [{ owner: "acme-test", name: "queued" }],
  });
  const repo = makeRepo(
    join(temp("repo"), "queued"),
    "git@github.com:acme-test/queued.git",
  );
  const env = personEnv({ OFS_HOME: home });
  const drivers = fakeDrivers();
  const ofs: Home["ofs"] = async (args, rule = {}) => {
    let out = "";
    let err = "";
    const code = await runCli(
      args,
      { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
      {
        env,
        cwd: repo,
        interactive: true,
        runtime: { pollMs: 20, driverFactory: drivers.factory },
        pluginLimits: { ...PLUGIN_LIMITS, requestMs: 400, graceMs: 400 },
        // One try in a runner's life, unless a test asks for more.
        deliveryRule: { ...DELIVERY_RULE, backoffMs: 600_000, ...rule },
      },
    );
    expect(err).toBe("");
    expect(code, out).toBe(0);
    return out;
  };
  await ofs(["register", folder, "--checkout", `acme-test/queued=${repo}`]);
  const factory = present(readConfig(env).factories[0], "the factory");
  return { home, repo, env, factory, ofs };
}

/** Links a plugin written on the spot and enables it. */
async function withPlugin(at: Home, id: string, code: string): Promise<void> {
  await at.ofs(["plugin", "link", writePlugin(temp("p"), id, code, FIELDS)]);
  await at.ofs(["plugin", "enable", id, "--factory", "deliveries"]);
}

/** One task from its request to its end: queued, run to its gate, answered, run to completion. */
async function runTask(at: Home, rule?: Partial<DeliveryRule>) {
  const taskId = taskIdFrom(await at.ofs(["run", "some work", "--detach"]));
  const first = await at.ofs(["start", "--drain"], rule);
  const gate = present(
    /at gate ship \((g-[a-z0-9]+)\)/.exec(first)?.[1],
    "a gate",
  );
  await at.ofs(["answer", gate, "approve", "--no-run"]);
  const second = await at.ofs(["start", "--drain"], rule);
  expect(second).toContain(`deliveries ${taskId} completed`);
  return { taskId, out: first + second };
}

/** The types of the task's own events, in the order of its log. */
function logOf(at: Home): string[] {
  const db = new DatabaseSync(
    join(at.home, "factories", at.factory.id, "state.db"),
    { readOnly: true },
  );
  try {
    return db
      .prepare("SELECT type FROM events ORDER BY seq")
      .all()
      .map((row) => String(row["type"]));
  } finally {
    db.close();
  }
}

const deliverySchema = z.looseObject({
  delivered: z.number(),
  failures: z.number(),
  pausedAt: z.string().optional(),
  lastError: z.string().optional(),
});
const listSchema = z.array(
  z.looseObject({
    id: z.string(),
    enabledFor: z.array(z.looseObject({ delivery: deliverySchema.optional() })),
  }),
);

/** How deliveries to each plugin stand, by plugin id, as `ofs plugin list --json` gives it. */
async function deliveries(at: Home) {
  const listed = parseJson(
    listSchema,
    await at.ofs(["plugin", "list", "--json"]),
  );
  return Object.fromEntries(
    listed.map((p) => [p.id, p.enabledFor[0]?.delivery]),
  );
}

const published = (at: Home) =>
  readPublished(at.factory, {
    limit: 100,
    types: PUBLISHED_TYPES,
    env: at.env,
  });

describe("the example plugin", () => {
  it("is delivered the events it subscribed to, and its observation is kept", async () => {
    const at = await newHome();
    const folder = temp("hello");
    cpSync(EXAMPLE, folder, { recursive: true });
    await build({
      entryPoints: [join(folder, "src", "index.js")],
      outfile: join(folder, "dist", "index.mjs"),
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node24",
      alias: { "ofs-runtime/plugin-sdk": SDK },
    });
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
    const kept = readRecords(at.factory.id, { task: taskId }, at.env);
    expect(kept).toEqual([
      {
        plugin: "example.hello",
        storedAt: expect.any(String),
        record: {
          record: "observation",
          id: ended.id,
          task: taskId,
          time: ended.time,
          kind: "hello.ended",
          status: "good",
          text: "hello from deliveries: the task completed",
        },
      },
    ]);
    // The gate that opened and the end; the other three types it did not ask for.
    expect((await deliveries(at))["example.hello"]).toMatchObject({
      delivered: 2,
      failures: 0,
    });
    const doctor = await at.ofs(["plugin", "doctor"]);
    expect(doctor).toMatch(
      /deliveries: 2 events delivered, the last at \S+ answered in \d+ ms\n {4}waiting to be delivered: 0 events/,
    );
    expect(await at.ofs(["plugin", "list"])).toContain(
      "deliveries for deliveries: 2 events delivered",
    );

    // Uninstalling keeps what it stored; --purge removes it, also afterwards.
    const uninstall = ["plugin", "uninstall", "example.hello"];
    expect(await at.ofs(uninstall)).toContain("the records it stored are kept");
    expect(readRecords(at.factory.id, {}, at.env)).toHaveLength(1);
    expect(await at.ofs([...uninstall, "--purge"])).toContain(
      "example.hello is not installed; removed the 1 records it stored",
    );
    expect(readRecords(at.factory.id, {}, at.env)).toEqual([]);
    expect(readRecords("no-such-factory", {}, at.env)).toEqual([]);
  });
});

describe("deliveries", () => {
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
    const { taskId, out } = await runTask(at, { failures: 2, backoffMs: 0 });
    expect(logOf(at)).toEqual(logOf(plain));

    // The task ended while neither had answered one event; the plugin beside them got them all.
    const state = await deliveries(at);
    expect(state["example.a-hangs"]).toMatchObject({
      delivered: 0,
      failures: 2,
      pausedAt: expect.any(String),
      lastError: "did not answer events.deliver within 400 ms",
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
      `plugin example.a-hangs is paused for deliveries after 2 failed deliveries: did not answer events.deliver within 400 ms; see: ofs plugin doctor example.a-hangs; resume with: ofs plugin enable example.a-hangs --factory ${at.factory.id}`,
    );
    expect(out.indexOf(`deliveries ${taskId} waiting_gate`)).toBeLessThan(
      out.indexOf("plugin example.a-hangs is paused"),
    );
    expect(await at.ofs(["plugin", "list"])).toMatch(
      /deliveries for deliveries: PAUSED since \S+ after 2 failed deliveries: did not answer/,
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
      lastError: "did not answer events.deliver within 400 ms",
    });
    expect((await deliveries(at))["example.a-hangs"]?.pausedAt).toBeUndefined();
  });
});

/** Answers a delivery with one observation about its first event; `fields` replace its own. */
const observation = (fields: string) =>
  `return { records: events.slice(0, 1).map((e) => ({ record: "observation", id: e.id, task: e.task.id, time: e.time, kind: "seen", status: "neutral", text: "seen", ${fields} })) };`;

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
        deliveries: { limits: { ...PLUGIN_LIMITS, graceMs: 200 } },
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

describe("what a plugin answers", () => {
  const cases: [string, string, string[], string][] = [
    [
      "a record about a task that is not of the delivery",
      observation('task: "t-other"'),
      FIELDS.permissions,
      'records.0.task: "t-other" is not the task of an event of this delivery',
    ],
    [
      "a text over the limit",
      observation('text: "x".repeat(2001)'),
      FIELDS.permissions,
      "records.0.text: ",
    ],
    [
      "a link that is no address of the web",
      observation('link: { kind: "outside", url: "javascript:alert(1)" }'),
      FIELDS.permissions,
      "records.0.link",
    ],
    [
      "something that changes a task",
      "return { veto: true };",
      FIELDS.permissions,
      '"veto"',
    ],
    [
      "a record without the permission to store",
      observation(""),
      ["tasks:delivery"],
      "a record its permissions do not cover: an observation needs storage:own",
    ],
  ];

  it.each(cases)("is refused whole: %s", async (_, code, permissions, why) => {
    const at = await newHome();
    const folder = writePlugin(temp("p"), "example.bad", plugin(code), {
      ...FIELDS,
      permissions,
    });
    await at.ofs(["plugin", "link", folder]);
    await at.ofs([
      "plugin",
      "enable",
      "example.bad",
      "--factory",
      "deliveries",
    ]);
    await at.ofs(["run", "some work", "--detach"]);
    await at.ofs(["start", "--drain"]);
    const state = (await deliveries(at))["example.bad"];
    expect(state).toMatchObject({ delivered: 0, failures: 1 });
    expect(state?.lastError).toContain(why);
    expect(readRecords(at.factory.id, {}, at.env)).toEqual([]);
  });

  it("is kept with a link, and replaced by a record of the same id", async () => {
    const at = await newHome();
    const link = 'link: { kind: "inside", path: "/tasks" }';
    await withPlugin(
      at,
      "example.good",
      plugin(observation(`id: "one", ${link}`)),
    );
    await runTask(at, { batch: 1 });
    const kept = readRecords(at.factory.id, { plugin: "example.good" }, at.env);
    expect(kept.map((k) => k.record)).toMatchObject([
      { id: "one", link: { kind: "inside", path: "/tasks" } },
    ]);
  });
});

describe("a linked plugin that changed", () => {
  it("is not delivered an event it did not subscribe to when it was enabled", async () => {
    const at = await newHome();
    const folder = writePlugin(
      temp("p"),
      "example.more",
      plugin("return {};"),
      {
        ...FIELDS,
        events: EVERY.slice(0, 1),
      },
    );
    await at.ofs(["plugin", "link", folder]);
    await at.ofs([
      "plugin",
      "enable",
      "example.more",
      "--factory",
      "deliveries",
    ]);
    writePlugin(folder, "example.more", plugin("return {};"), FIELDS);
    await at.ofs(["run", "some work", "--detach"]);
    await at.ofs(["start", "--drain"]);
    const state = (await deliveries(at))["example.more"];
    expect(state?.lastError).toContain(
      "not started: it now subscribes to task.delivered@1, task.ended@1, gate.answered@1, gate.opened@0, which it did not when it was enabled",
    );
    const doctor = await cli(["plugin", "doctor"], at);
    expect(doctor.out).toContain("FAILED: not started: it now subscribes to");
  });
});
