/**
 * Poll triggers in `ofs start` (docs/execution.md, "Poll triggers"): a failed poll starts nothing
 * and marks nothing seen, `maxItems` holds the rest for a later poll, an item the factory refuses
 * is logged with its key and reason, and only `ofs start` ever runs a poll. The clock is the
 * runtime's, fixed and moved by hand; no test sleeps or reads the real clock for a schedule.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Store } from "../../src/exec/store.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { connect, homeEnv } from "../mcp/helpers.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/**
 * The command of the trigger: it notes each run in `polled.txt`, exits with the code in
 * `exit.txt` when there is one, never ends when `hang.txt` exists, and else prints `items.jsonl`.
 */
const LIST = `import { appendFileSync, existsSync, readFileSync } from "node:fs";
const here = (name) => new URL(name, import.meta.url);
appendFileSync(here("polled.txt"), "x");
if (existsSync(here("exit.txt"))) process.exit(Number(readFileSync(here("exit.txt"), "utf8")));
if (existsSync(here("hang.txt"))) setInterval(() => {}, 1000);
else process.stdout.write(readFileSync(here("items.jsonl"), "utf8"));
`;

interface Options {
  poll?: string;
  factoryExtra?: string;
}

/** A factory with one poll trigger every five minutes, registered in a scratch home. */
async function setup(options: Options = {}) {
  const home = temp("home");
  const repo = makeRepo(
    join(temp("app"), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  const dir = writeFactory(temp("factory"), {
    name: "trigger-factory",
    repositories: [{ owner: "example", name: "demo-app" }],
    factoryExtra: options.factoryExtra ?? "",
  });
  writeFileSync(join(dir, "list.mjs"), LIST);
  mkdirSync(join(dir, "automations", "inbox"), { recursive: true });
  writeFileSync(
    join(dir, "automations", "inbox", "automation.md"),
    `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  poll:\n    run: node list.mjs\n${options.poll ?? ""}---\nWork on an item of the inbox.\n`,
  );
  await registerFactory(dir, {
    env: homeEnv(home),
    checkouts: { "example/demo-app": repo },
  });
  const drivers = fakeDrivers();
  let now = Date.parse("2026-03-04T10:00:30Z");
  const start = async () => {
    const r = await cli(["start", "--drain"], {
      home,
      driverFactory: drivers.factory,
      runtime: { now: () => now, pollMs: 1 },
    });
    expect(r.code, r.out + r.err).toBe(0);
    return r.out;
  };
  /** Moves the clock to the next due time (every five minutes) and runs `ofs start --drain`. */
  const poll = async () => {
    now += 5 * 60_000;
    return start();
  };
  const items = (...lines: string[]) =>
    writeFileSync(join(dir, "items.jsonl"), `${lines.join("\n")}\n`);
  const read = <T>(fn: (s: Store) => T): T => {
    const opened = Store.open(
      { name: "trigger-factory", root: dir },
      { env: { OFS_HOME: home } },
    );
    try {
      return fn(opened);
    } finally {
      opened.close();
    }
  };
  const runs = () =>
    existsSync(join(dir, "polled.txt"))
      ? readFileSync(join(dir, "polled.txt"), "utf8").length
      : 0;
  // The first look arms the trigger: nothing is due before 10:05.
  await start();
  return { home, dir, repo, drivers, start, poll, items, read, runs };
}

/** One line of the listing: an item with a key, a request, and the fields given. */
const item = (
  key: string,
  extra: { ticket?: string; criteria?: string[] } = {},
) => JSON.stringify({ key, request: `Do ${key}.`, ...extra });

/** A clock long past every due time: whatever looked at the trigger would poll. */
const late = () => Date.parse("2026-03-05T10:00:00Z");

describe("poll triggers: a poll that fails", () => {
  it("starts nothing on a non-zero exit, marks nothing seen, and polls again at the next due time", async () => {
    const t = await setup();
    t.items(item("a"), item("b"));
    writeFileSync(join(t.dir, "exit.txt"), "3");
    const failed = await t.poll();
    expect(failed).toContain(
      "poll trigger-factory/inbox failed: the command exited with code 3; nothing started",
    );
    expect(t.read((s) => s.polls())).toMatchObject([
      {
        result: "failed",
        reason: "the command exited with code 3",
        exitCode: 3,
        items: 0,
        new: 0,
        started: [],
      },
    ]);
    expect(t.read((s) => s.listTasks())).toEqual([]);
    // Polled again at the next due time; the items were not marked seen, so both start.
    rmSync(join(t.dir, "exit.txt"));
    const next = await t.poll();
    expect(next).toContain("2 items, 2 new; started");
    expect(t.read((s) => s.listTasks())).toHaveLength(2);
    expect(t.runs()).toBe(2);
  });

  it("starts nothing when one line is not a valid item, not even the valid ones", async () => {
    const t = await setup();
    t.items(item("a"), '{"key": "b"}', "not json");
    const failed = await t.poll();
    expect(failed).toContain(
      "failed: line 2 is not a valid item: `request` is not a non-empty string",
    );
    expect(t.read((s) => s.polls())[0]).toMatchObject({
      result: "failed",
      exitCode: 0,
      started: [],
    });
    expect(t.read((s) => s.listTasks())).toEqual([]);
    t.items(item("a"), item("b"));
    expect(await t.poll()).toContain("2 items, 2 new");
    expect(t.read((s) => s.listTasks())).toHaveLength(2);
  });

  it("stops a poll at its timeout and starts nothing", async () => {
    const t = await setup({ poll: "    timeoutSeconds: 1\n" });
    t.items(item("a"));
    writeFileSync(join(t.dir, "hang.txt"), "");
    const failed = await t.poll();
    expect(failed).toContain("failed: the command timed out after 1s");
    expect(t.read((s) => s.polls())[0]).toMatchObject({
      result: "failed",
      exitCode: null,
    });
    expect(t.read((s) => s.listTasks())).toEqual([]);
  });
});

describe("poll triggers: what one poll starts", () => {
  it("starts maxItems new items, holds the rest, and starts those at a later poll", async () => {
    const t = await setup({ poll: "    maxItems: 2\n" });
    t.items(item("a"), item("b"), item("c"), item("a"));
    const first = await t.poll();
    // Four lines; a key listed twice is one new item.
    expect(first).toContain("4 items, 3 new; started t-");
    expect(first).toContain("held for a later poll (over maxItems 2): c");
    const [poll] = t.read((s) => s.polls());
    expect(poll?.items).toBe(4);
    expect(poll?.started.map((s) => s.key)).toEqual(["a", "b"]);
    expect(poll?.held).toEqual(["c"]);
    const second = await t.poll();
    expect(second).toContain("4 items, 1 new; started t-");
    expect(t.read((s) => s.polls())[1]?.started.map((s) => s.key)).toEqual([
      "c",
    ]);
    expect(t.read((s) => s.listTasks())).toHaveLength(3);
  });

  it("refuses an item without criteria where they are required, logs it once per reason, and starts it with criteria", async () => {
    const t = await setup({
      factoryExtra: "x-ofs:\n  request:\n    criteria: required\n",
    });
    t.items(item("a"), item("b", { criteria: ["b is done"] }));
    const first = await t.poll();
    expect(first).toContain("refused a: trigger-factory requires acceptance");
    const [poll] = t.read((s) => s.polls());
    expect(poll?.started.map((s) => s.key)).toEqual(["b"]);
    expect(poll?.refused).toEqual([
      {
        key: "a",
        reason: expect.stringContaining(
          "requires acceptance criteria with every request",
        ),
      },
    ]);
    // The same reason again: not logged again, and still not started.
    const again = await t.poll();
    expect(again).not.toContain("refused a");
    expect(t.read((s) => s.polls())[1]).toMatchObject({ new: 1, refused: [] });
    // A ticket key nothing may link to is another reason, so it is logged.
    t.items(item("a", { ticket: "../up" }), item("b"));
    expect(await t.poll()).toContain('refused a: ticket "../up" is not');
    // Listed with criteria, it starts.
    t.items(item("a", { criteria: ["a is done"] }), item("b"));
    const last = await t.poll();
    expect(last).toContain("2 items, 1 new; started t-");
    expect(t.read((s) => s.polls())[3]?.started.map((s) => s.key)).toEqual([
      "a",
    ]);
    expect(t.read((s) => s.listTasks())).toHaveLength(2);
  });

  it("queues the tasks it starts, so the limit of tasks at once holds", async () => {
    const t = await setup({ poll: "    maxItems: 5\n" });
    updateConfig(homeEnv(t.home), (c) => {
      c.limits.parallelRuns = 1;
    });
    t.items(item("a"), item("b"), item("c"));
    const out = await t.poll();
    // Created queued, then run one at a time: each run ends before the next one starts.
    let running = 0;
    let most = 0;
    for (const line of out.split("\n")) {
      if (line.startsWith("running trigger-factory t-")) running += 1;
      if (/^trigger-factory t-\S+ waiting_gate/.test(line)) running -= 1;
      most = Math.max(most, running);
    }
    expect(most).toBe(1);
    const tasks = t.read((s) => s.listTasks());
    expect(tasks.map((task) => task.status)).toEqual([
      "waiting_gate",
      "waiting_gate",
      "waiting_gate",
    ]);
  });
});

describe("poll triggers: only ofs start polls", () => {
  it("never runs a poll from ofs run, ofs resume or the MCP server", async () => {
    const t = await setup();
    t.items(item("a"));
    const run = await cli(["run", "A task by hand."], {
      home: t.home,
      cwd: t.repo,
      driverFactory: t.drivers.factory,
      runtime: { now: late, pollMs: 1 },
    });
    expect(run.code, run.out + run.err).toBe(0);
    const taskId = taskIdFrom(run.out);
    const resumed = await cli(["resume", taskId], {
      home: t.home,
      driverFactory: t.drivers.factory,
      runtime: { now: late, pollMs: 1 },
    });
    expect(resumed.code, resumed.out + resumed.err).toBe(0);
    const mcp = await connect({
      home: t.home,
      spawnPid: process.pid,
      driverFactory: t.drivers.factory,
      now: late,
    });
    try {
      const started = await mcp.call("start_task", {
        request: "A task from an agent.",
        cwd: t.repo,
      });
      expect(started.isError, started.text).toBe(false);
    } finally {
      await mcp.close();
    }
    expect(t.runs()).toBe(0);
    expect(t.read((s) => s.polls())).toEqual([]);
  });
});
