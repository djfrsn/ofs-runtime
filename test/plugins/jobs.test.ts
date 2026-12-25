/**
 * Jobs (docs/plugins.md, "Jobs"), with real plugin processes. The runner's clock is the test's own,
 * so an interval or a wait passes by setting it: nothing here waits for one.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  DELIVERY_RULE,
  readRecords,
} from "../../src/plugins/extension-store.js";
import { BESIDE } from "../helpers/beside.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { gone, pidWritten } from "../helpers/pid-file.js";
import { cli, parseJson, personEnv, useTemp } from "../runtime/helpers.js";
import {
  builtExample,
  deliveries,
  newHome,
  plugin,
  withPlugin,
  type Home,
} from "./deliver-helpers.js";
import { registerFactory } from "./helpers.js";
import {
  Clock,
  holds,
  homeWithJob,
  HOUR,
  ID,
  runner,
  SYNC,
  until,
  written,
} from "./jobs-helpers.js";

const temp = useTemp("file");
const built = useBuiltCli("modules");

/** Counts its runs in its checkpoint, and says the count in its one record. */
const COUNTS = `const n = (checkpoint?.n ?? 0) + 1; return { records: [view("run " + n)], checkpoint: { n, more: ["é", null, 1.5] } };`;
const checkpointOf = (n: number) => ({ n, more: ["é", null, 1.5] });

/** The texts of the records the host keeps. */
const kept = (at: Home) =>
  readRecords(at.factory.id, {}, at.env).map(({ record }) =>
    record.record === "view"
      ? record.view.body
      : "text" in record
        ? record.text
        : record,
  );

/** What is kept after the example's job ran `n` times. */
const greeted = (n: number) => [
  [
    {
      type: "text",
      text: `hello, deliveries: greeting number ${n}, tasks ended: 0`,
    },
  ],
];

const jobsSchema = z.array(
  z.looseObject({
    enabledFor: z.array(
      z.looseObject({
        jobs: z.array(z.record(z.string(), z.json())).optional(),
        delivery: z.looseObject({ failures: z.number() }).optional(),
      }),
    ),
  }),
);

/** What `ofs plugin list --json` says of the plugin for its factory. */
async function listed(at: Home) {
  const all = parseJson(jobsSchema, await at.ofs(["plugin", "list", "--json"]));
  return all[0]?.enabledFor[0];
}

const newTask = (at: Home) => at.ofs(["run", "some work", "--detach"]);

describe("the schedule", BESIDE, () => {
  it("runs a job once when its plugin is enabled, then an interval after its last start, with its last checkpoint", async () => {
    const { at, asked } = await homeWithJob(temp, { run: COUNTS });
    const clock = new Clock();
    const first = runner(at, clock);
    await first.pass();
    await first.pass();
    expect(asked()).toEqual([{ job: "sync", checkpoint: null }]);
    expect(kept(at)).toEqual([[{ type: "text", text: "run 1" }]]);

    clock.now += HOUR - 1;
    await first.pass();
    expect(asked()).toHaveLength(1);
    clock.now += 1;
    await first.pass();
    expect(asked().slice(1)).toEqual([
      { job: "sync", checkpoint: checkpointOf(1) },
    ]);
    expect(kept(at)).toEqual([[{ type: "text", text: "run 2" }]]);

    // Another runner, after a restart: the same, from the same checkpoint.
    await first.pump.end();
    const second = runner(at, clock);
    await second.pass();
    expect(asked()).toHaveLength(2);
    clock.now += HOUR;
    await second.pass();
    expect(asked().slice(2)).toEqual([
      { job: "sync", checkpoint: checkpointOf(2) },
    ]);
  });

  it("runs a job once after the runner was off for five intervals", async () => {
    const { at, asked } = await homeWithJob(temp, { run: COUNTS });
    const clock = new Clock();
    await runner(at, clock).pass();
    clock.now += 5 * HOUR;
    const later = runner(at, clock);
    await later.pass();
    await later.pass();
    clock.now += HOUR - 1;
    await later.pass();
    expect(asked()).toHaveLength(2);
  });

  it("runs the example's job in ofs start --drain, which waits for none that is not due", async () => {
    const at = await newHome(temp);
    await at.ofs(["plugin", "install", await builtExample(temp, "hello")]);
    const enable = [
      "plugin",
      "enable",
      "example.hello",
      "--factory",
      "deliveries",
    ];
    await at.ofs(enable);
    await at.ofs(["start", "--drain"]);
    // It is due again in 15 minutes: this runner ends without it.
    await at.ofs(["start", "--drain"]);
    expect(kept(at)).toEqual(greeted(1));
    // Enabling it is what makes it run at once, and its checkpoint is still there.
    await at.ofs(enable);
    await at.ofs(["start", "--drain"]);
    expect(kept(at)).toEqual(greeted(2));
  });
});

describe("a job that fails", BESIDE, () => {
  it.each([
    [
      "a record that is refused",
      `return { records: [view("good"), { record: "observation", id: "a", task: "t-none", time: "2026-01-01T00:00:00Z", kind: "a", status: "good", text: "a" }], checkpoint: { n: 9 } };`,
      'answered a job with what is not valid: records.1.task: "t-none" is not a task of the factory',
    ],
    [
      "a checkpoint over the limit",
      `return { records: [view("good")], checkpoint: "x".repeat(16 * 1024 - 1) };`,
      "answered a job with a checkpoint of 16385 bytes, over the limit of 16384 bytes",
    ],
    [
      "no checkpoint",
      `return { records: [view("good")] };`,
      "answered a job with what is not valid: checkpoint: ",
    ],
  ])(
    "stores nothing of an answer with %s, and says why",
    async (_, bad, why) => {
      const { at, asked } = await homeWithJob(temp, {
        run: `if (checkpoint?.n === 1) { ${bad} } ${COUNTS}`,
      });
      const clock = new Clock();
      const runs = runner(at, clock);
      await runs.pass();
      clock.now += HOUR;
      await runs.pass();
      expect(kept(at)).toEqual([[{ type: "text", text: "run 1" }]]);
      expect(await listed(at)).toMatchObject({
        delivery: { failures: 1, lastError: expect.stringContaining(why) },
        jobs: [
          {
            id: "sync",
            outcome: "failed",
            startedAt: clock.iso(),
            error: expect.stringContaining(why),
            due: new Date(clock.now + 1000).toISOString(),
          },
        ],
      });
      // Tried again after the wait of a failed delivery, from the checkpoint before.
      clock.now += 1000;
      await runs.pass();
      expect(asked().slice(1)).toEqual([
        { job: "sync", checkpoint: checkpointOf(1) },
        { job: "sync", checkpoint: checkpointOf(1) },
      ]);
    },
  );

  it("keeps a checkpoint of exactly the limit, and a record about a task of the factory", async () => {
    const { at } = await homeWithJob(temp, {
      run: `return { records: [{ record: "observation", id: "a", task: "TASK", time: "2026-01-01T00:00:00Z", kind: "a", status: "good", text: "about it" }], checkpoint: "x".repeat(16 * 1024 - 2) };`,
    });
    const task = /t-[a-z0-9]+/.exec(await newTask(at))?.[0] ?? "";
    const { path } = parseJson(
      z.array(z.looseObject({ path: z.string() })).min(1),
      await at.ofs(["plugin", "list", "--json"]),
    )[0]!;
    const entry = join(path, "index.mjs");
    writeFileSync(entry, readFileSync(entry, "utf8").replace("TASK", task));
    await runner(at, new Clock()).pass();
    expect(kept(at)).toEqual(["about it"]);
    expect((await listed(at))?.jobs).toMatchObject([{ outcome: "worked" }]);
  });

  it("waits and pauses the plugin by the rule of deliveries, until it is enabled again", async () => {
    const { at, enable, asked, lines } = await homeWithJob(temp, {
      run: "process.exit(3);",
    });
    const clock = new Clock();
    const runs = runner(at, clock);
    await runs.pass();
    for (const [n, wait] of [1000, 2000, 4000, 8000].entries()) {
      clock.now += wait - 1;
      await runs.pass();
      expect(asked()).toHaveLength(n + 1);
      clock.now += 1;
      await runs.pass();
      expect(asked()).toHaveLength(n + 2);
    }
    const why =
      "job sync: ended with exit code 3 before the host was done with it";
    expect(runs.log).toEqual([
      `plugin ${ID} is paused for deliveries after 5 failures in a row: ${why}; see: ofs plugin doctor ${ID}; resume with: ofs plugin enable ${ID} --factory ${at.factory.id}`,
    ]);
    const started = lines().filter(([what]) => what === "starts").length;
    clock.now += 24 * HOUR;
    await runs.pass();
    await runner(at, clock).pass();
    expect(lines().filter(([what]) => what === "starts")).toHaveLength(started);
    const doctor = await cli(["plugin", "doctor"], at);
    expect(doctor.code).toBe(1);
    expect(doctor.out).toContain(`after 5 failures in a row: ${why}; resume`);
    expect(doctor.out).toMatch(
      /job sync: last run at \S+ FAILED: ended with exit code 3 .*; not due while the plugin is paused/,
    );

    await enable();
    // The runner sees it within the 10 seconds after which it looks at a log that stands still.
    clock.now += 10_000;
    await runs.pass();
    expect(asked()).toHaveLength(6);
    expect((await listed(at))?.delivery).toMatchObject({ failures: 1 });
  });

  it("is paused for it also when deliveries to the plugin work in between", async () => {
    const { at, words } = await homeWithJob(temp, {
      run: "process.exit(3);",
      events: true,
    });
    const clock = new Clock();
    const runs = runner(at, clock, { failures: 2 });
    await newTask(at);
    await runs.pass(1);
    await newTask(at);
    clock.now += 1000;
    await runs.pass(2);
    const pass = ["starts", "delivery", "delivery answers", "job"];
    expect(words()).toEqual([...pass, ...pass]);
    expect(await listed(at)).toMatchObject({
      delivery: { delivered: 2, failures: 2, pausedAt: expect.any(String) },
    });
  });

  it("misses a deadline of its own, which is longer than a delivery's", async () => {
    expect(DELIVERY_RULE.jobMs).toBeGreaterThan(DELIVERY_RULE.answerMs);
    const { at } = await homeWithJob(temp, {
      run: "await once(() => false);",
    });
    await runner(at, new Clock(), { jobMs: 50 }, { graceMs: 200 }).pass();
    expect((await listed(at))?.jobs).toMatchObject([
      { outcome: "failed", error: "did not answer jobs.run within 50 ms" },
    ]);
  });
});

describe("a job and a delivery of one plugin", BESIDE, () => {
  it("take turns, neither is lost, and another plugin is delivered to meanwhile", async () => {
    const files = temp("files");
    const delivering = join(files, "delivering");
    const delivered = join(files, "delivered");
    const working = join(files, "working");
    const worked = join(files, "worked");
    const { at, words } = await homeWithJob(temp, {
      deliver: `${holds(delivering, delivered)} return {};`,
      run: `if (checkpoint === 1) { ${holds(working, worked)} } return { records: [], checkpoint: (checkpoint ?? 0) + 1 };`,
      events: true,
    });
    const clock = new Clock();
    const runs = runner(at, clock);
    await runs.pass();
    expect(words()).toEqual(["starts", "job", "job answers"]);

    // The job comes due while a delivery has not been answered.
    await newTask(at);
    runs.look(1);
    await pidWritten(delivering);
    clock.now += HOUR;
    runs.look(1);
    expect(words().slice(3)).toEqual(["starts", "delivery"]);
    writeFileSync(delivered, "");
    // The job runs after it, and an event comes while it has not answered.
    await pidWritten(working);
    await withPlugin(at, "example.other", plugin("return {};"));
    await newTask(at);
    runs.look(2);
    await until(
      async () => (await deliveries(at))["example.other"]?.delivered === 2,
      "both events delivered to the other plugin",
    );
    const upToJob = ["starts", "delivery", "delivery answers", "job"];
    expect(words().slice(3)).toEqual(upToJob);
    writeFileSync(worked, "");
    await runs.idle();
    // The next look, with no news of the log and no time gone by.
    await runs.pass(2);
    expect(words().slice(3)).toEqual([
      ...upToJob,
      "job answers",
      "starts",
      "delivery",
      "delivery answers",
    ]);
  });

  it("is due again at once, from the same checkpoint, after its runner was stopped in it", async () => {
    const pid = join(temp("files"), "pid");
    const { at, asked } = await homeWithJob(temp, {
      run: `if (!${written(pid)}) { writeFileSync(${JSON.stringify(pid)}, String(process.pid)); await once(() => false); } ${COUNTS}`,
    });
    const clock = new Clock();
    const stopped = runner(at, clock, {}, { graceMs: 200 });
    stopped.look();
    const started = await pidWritten(pid);
    await stopped.pump.end();
    expect(await gone(started)).toBe(true);
    expect(await listed(at)).toMatchObject({
      delivery: { failures: 0 },
      jobs: [{ outcome: "unfinished", due: clock.iso() }],
    });
    await runner(at, clock).pass();
    expect(asked().map(({ checkpoint }) => checkpoint)).toEqual([null, null]);
    expect(kept(at)).toEqual([[{ type: "text", text: "run 1" }]]);
  });
});

describe("what runs no job", BESIDE, () => {
  it("a plugin without the permission jobs:sync", async () => {
    // It declares one all the same, when it is started for an event.
    const { at, words } = await homeWithJob(temp, {
      run: COUNTS,
      events: true,
      permissions: ["ui:contribute"],
    });
    const runs = runner(at, new Clock());
    await runs.pass(1);
    expect(words()).toEqual([]);
    await newTask(at);
    await runs.pass(2);
    expect(words()).toEqual(["starts"]);
    expect(await listed(at)).toMatchObject({
      delivery: {
        lastError:
          "declared more than its permissions cover: jobs need jobs:sync",
      },
    });
  });

  it("a plugin enabled again without the permission, whose earlier job is not looked for either", async () => {
    const { at, enable, asked } = await homeWithJob(temp, {
      run: COUNTS,
      events: true,
    });
    const clock = new Clock();
    const runs = runner(at, clock);
    await runs.pass();
    const { path } = parseJson(
      z.array(z.looseObject({ path: z.string() })).min(1),
      await at.ofs(["plugin", "list", "--json"]),
    )[0]!;
    const manifest = join(path, "ofs-plugin.json");
    const text = readFileSync(manifest, "utf8");
    writeFileSync(manifest, text.replace('"jobs:sync",', ""));
    await enable();
    clock.now += HOUR;
    await runs.pass();
    // A job that is due and never run would make every look start a pass: --drain would not end.
    runs.look();
    expect(runs.pump.busy).toBe(0);
    expect(asked()).toHaveLength(1);
    expect((await listed(at))?.jobs).toBeUndefined();
  });

  it("a machine with no enabled plugin, where the runner loads one module of the host", async () => {
    const home = temp("home");
    await registerFactory(home, temp("f"), "one-factory");
    const list = join(temp("loaded"), "modules");
    const preload = new URL("../helpers/loaded-modules.mjs", import.meta.url);
    const args = ["--import", preload.href, built.entry(), "start", "--drain"];
    const run = spawnSync(process.execPath, args, {
      env: personEnv({ OFS_HOME: home, OFS_TEST_LOADED: list }),
      encoding: "utf8",
    });
    expect([run.status, run.stderr]).toEqual([0, ""]);
    const host = readFileSync(list, "utf8")
      .split("\n")
      .flatMap((url) => /\/dist\/plugins\/(.+)$/.exec(url)?.[1] ?? []);
    // What starts a plugin is not among them, so nothing can have been started.
    expect(host).toEqual(["pump.js"]);
  });
});

describe("what list and doctor say of a job", BESIDE, () => {
  it("when it last ran, how it ended and when it is due", async () => {
    const { at } = await homeWithJob(temp, { run: COUNTS });
    const clock = new Clock();
    const doctor = async () =>
      parseJson(
        z.array(
          z.looseObject({
            factories: z.array(z.looseObject({ jobs: z.json() })),
          }),
        ),
        await at.ofs(["plugin", "doctor", "--json"]),
      )[0]?.factories[0]?.jobs;
    expect(await doctor()).toEqual([
      { ...SYNC, outcome: "never", due: expect.any(String) },
    ]);
    expect(await at.ofs(["plugin", "doctor"])).toMatch(
      /\n {4}job sync: has not run yet; due at \S+Z\n/,
    );

    await runner(at, clock).pass();
    const due = new Date(clock.now + HOUR).toISOString();
    const report = {
      ...SYNC,
      outcome: "worked",
      startedAt: clock.iso(),
      endedAt: clock.iso(),
      ms: expect.any(Number),
      due,
    };
    expect(await doctor()).toEqual([report]);
    expect((await listed(at))?.jobs).toEqual([report]);
    const line = `job sync: last run at ${clock.iso()} worked, in \\d+ ms; due at ${due}\n`;
    expect(await at.ofs(["plugin", "doctor"])).toMatch(
      new RegExp(`\n {4}${line}`),
    );
    expect(await at.ofs(["plugin", "list"])).toMatch(
      new RegExp(`\n {2}for deliveries, ${line}`),
    );
  });

  it("also with a store from before jobs ran, and nothing after a purge", async () => {
    const { at, enable, asked } = await homeWithJob(temp, { run: COUNTS });
    const clock = new Clock();
    await runner(at, clock).pass();
    const db = new DatabaseSync(
      join(at.home, "factories", at.factory.id, "extension.db"),
    );
    db.exec("DROP TABLE jobs");
    db.close();
    expect((await listed(at))?.jobs).toMatchObject([{ outcome: "never" }]);
    await runner(at, clock).pass();
    expect(asked()).toHaveLength(2);

    const { path = "" } = parseJson(
      z.array(z.looseObject({ path: z.string() })),
      await at.ofs(["plugin", "list", "--json"]),
    )[0]!;
    await at.ofs(["plugin", "uninstall", ID, "--purge"]);
    await at.ofs(["plugin", "link", path]);
    await enable();
    clock.now = Date.now();
    await runner(at, clock).pass();
    expect(asked()[2]).toEqual({ job: "sync", checkpoint: null });
  });
});
