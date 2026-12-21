/**
 * `ofs triggers` (docs/cli.md): each poll trigger with its schedule, its last poll and when it is
 * next due, and one trigger's polls newest first. It reads only. The polls are made by
 * `ofs start --drain` on the runtime's clock, fixed and moved by hand.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { factoryPaths } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const temp = useTemp();

/** Prints `items.jsonl`, notes each run in `polled.txt`, and exits with `exit.txt` when there is one. */
const LIST = `import { appendFileSync, existsSync, readFileSync } from "node:fs";
const here = (name) => new URL(name, import.meta.url);
appendFileSync(here("polled.txt"), "x");
process.stdout.write(readFileSync(here("items.jsonl"), "utf8"));
if (existsSync(here("exit.txt"))) process.exitCode = Number(readFileSync(here("exit.txt"), "utf8"));
`;

const AUTOMATION = `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  poll:\n    run: node list.mjs\n    maxItems: 2\n---\nWork on an item of the inbox.\n`;

const item = (key: string, extra: { ticket?: string } = {}) =>
  JSON.stringify({ key, request: `Do ${key}.`, ...extra });

const releases: Array<() => void> = [];
afterEach(() => {
  for (const release of releases.splice(0)) release();
});

/** A registered factory with one poll trigger every five minutes, armed at 10:00:30. */
async function setup(options: { trigger?: boolean; quiet?: boolean } = {}) {
  const home = temp("home");
  const repo = makeRepo(
    join(temp("app"), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  const dir = writeFactory(temp("factory"), {
    name: "trigger-factory",
    repositories: [{ owner: "example", name: "demo-app" }],
  });
  if (options.trigger !== false) {
    writeFileSync(join(dir, "list.mjs"), LIST);
    mkdirSync(join(dir, "automations", "inbox"), { recursive: true });
    writeFileSync(
      join(dir, "automations", "inbox", "automation.md"),
      AUTOMATION,
    );
  }
  if (options.quiet === true) {
    // A second trigger whose command lists nothing and never fails.
    writeFileSync(join(dir, "quiet.mjs"), "");
    mkdirSync(join(dir, "automations", "quiet"), { recursive: true });
    writeFileSync(
      join(dir, "automations", "quiet", "automation.md"),
      AUTOMATION.replace("node list.mjs", "node quiet.mjs"),
    );
  }
  await registerFactory(dir, {
    env: homeEnv(home),
    checkouts: { "example/demo-app": repo },
  });
  const drivers = fakeDrivers();
  let now = Date.parse("2026-03-04T10:00:30Z");
  const clock = () => now;
  const start = async () => {
    const r = await cli(["start", "--drain"], {
      home,
      driverFactory: drivers.factory,
      runtime: { now: clock, pollMs: 1 },
    });
    expect(r.code, r.out + r.err).toBe(0);
  };
  const poll = async () => {
    now += 5 * 60_000;
    await start();
  };
  /** Moves the clock a day on, past every due time. */
  const later = () => {
    now += 86_400_000;
  };
  const items = (...lines: string[]) =>
    writeFileSync(join(dir, "items.jsonl"), `${lines.join("\n")}\n`);
  const triggers = (...args: string[]) =>
    cli(["triggers", ...args], { home, runtime: { now: clock } });
  /** An `ofs start` process holding this home, alive on the test's clock. */
  const running = () => {
    const machine = MachineState.open(homeEnv(home), { now: clock });
    const lock = machine.acquireRuntimeLock();
    expect(lock.held).toBeDefined();
    releases.push(() => {
      lock.held?.release();
      machine.close();
    });
  };
  const runs = () =>
    existsSync(join(dir, "polled.txt"))
      ? readFileSync(join(dir, "polled.txt"), "utf8").length
      : 0;
  await start();
  return { home, dir, poll, later, items, triggers, running, runs };
}

describe("ofs triggers: the list", () => {
  it("names the automation, its schedule, its last poll with counts and its next due time (AC1)", async () => {
    const t = await setup();
    t.items(item("a"), item("b"), item("c"));
    await t.poll();
    t.running();
    const r = await t.triggers();
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("trigger-factory\n");
    expect(r.out).toContain(
      "  inbox  schedule */5 * * * *  (run: node list.mjs; maxItems 2)",
    );
    expect(r.out).toContain(
      "    last poll: 2026-03-04T10:05:30.000Z  ok; 3 items, 3 new, 2 started, 1 held, 0 refused",
    );
    expect(r.out).toContain("    next due: 2026-03-04T10:10:00.000Z\n");
    expect(r.out).not.toContain("not being polled");

    const j = await t.triggers("--json");
    expect(j.code, j.err).toBe(0);
    const view = JSON.parse(j.out);
    expect(view).toMatchObject({
      now: "2026-03-04T10:05:30.000Z",
      polling: true,
      factories: [
        {
          factory: { name: "trigger-factory" },
          triggers: [
            {
              automation: "inbox",
              schedule: ["*/5 * * * *"],
              run: "node list.mjs",
              maxItems: 2,
              timeoutSeconds: 120,
              nextDue: "2026-03-04T10:10:00.000Z",
              lastPoll: {
                at: "2026-03-04T10:05:30.000Z",
                result: "ok",
                items: 3,
                new: 3,
                held: ["c"],
                refused: [],
              },
            },
          ],
        },
      ],
    });
    expect(
      view.factories[0].triggers[0].lastPoll.started.map(
        (s: { key: string }) => s.key,
      ),
    ).toEqual(["a", "b"]);
  });

  it("says a trigger that never polled never did, and when it comes due", async () => {
    const t = await setup();
    t.running();
    const r = await t.triggers();
    expect(r.out).toContain("    last poll: never\n");
    expect(r.out).toContain("    next due: 2026-03-04T10:05:00.000Z\n");
  });

  it("says a factory without a poll trigger has none, and exits with 0 (AC2)", async () => {
    const t = await setup({ trigger: false });
    const r = await t.triggers();
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("trigger-factory: no poll triggers\n");
    const j = JSON.parse((await t.triggers("--json")).out);
    expect(j.factories[0].triggers).toEqual([]);
  });

  it("says the triggers are not polled and gives no due time when no ofs start runs (AC4)", async () => {
    const t = await setup();
    t.items(item("a"));
    await t.poll();
    const r = await t.triggers();
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain(
      "no ofs start process is running: the triggers are not being polled",
    );
    expect(r.out).toContain(
      "    next due: not polled (no ofs start process is running)\n",
    );
    expect(r.out).not.toMatch(/next due: \d/);
    const j = JSON.parse((await t.triggers("--json")).out);
    expect(j.polling).toBe(false);
    expect(j.factories[0].triggers[0]).not.toHaveProperty("nextDue");
    expect(j.factories[0].triggers[0].lastPoll.result).toBe("ok");
  });
});

describe("ofs triggers <automation>: the polls", () => {
  it("lists the polls newest first up to the limit, with started, held and refused keys and a failure's reason (AC3)", async () => {
    const t = await setup();
    // 10:05 ok: a and b start, c is held.
    t.items(item("a"), item("b"), item("c"));
    await t.poll();
    // 10:10 failed.
    writeFileSync(join(t.dir, "exit.txt"), "3");
    await t.poll();
    // 10:15 ok: c starts, d is refused.
    writeFileSync(join(t.dir, "exit.txt"), "0");
    t.items(item("c"), item("d", { ticket: "../up" }));
    await t.poll();

    const r = await t.triggers("inbox");
    expect(r.code, r.err).toBe(0);
    const lines = r.out.split("\n");
    const at = (time: string) =>
      lines.findIndex((l) => l.startsWith(`  2026-03-04T${time}`));
    expect(at("10:15:30")).toBeGreaterThan(-1);
    expect(at("10:15:30")).toBeLessThan(at("10:10:30"));
    expect(at("10:10:30")).toBeLessThan(at("10:05:30"));
    expect(r.out).toContain("last 3 of 3 polls, newest first:");
    expect(r.out).toContain(
      "  2026-03-04T10:10:30.000Z  failed: the command exited with code 3; 3 items, 1 new, 0 started, 0 held, 0 refused",
    );
    expect(r.out).toMatch(
      /\n {4}started t-\w+ \(a\), t-\w+ \(b\)\n {4}held c\n/,
    );
    expect(r.out).toMatch(
      /\n {4}started t-\w+ \(c\)\n {4}refused d: ticket "\.\.\/up" is not/,
    );

    const limited = await t.triggers("inbox", "--limit", "2");
    expect(limited.out).toContain("last 2 of 3 polls, newest first:");
    expect(limited.out).not.toContain("2026-03-04T10:05:30");

    const j = JSON.parse((await t.triggers("inbox", "--json")).out);
    expect(j).toMatchObject({
      factory: { name: "trigger-factory" },
      trigger: { automation: "inbox" },
      total: 3,
    });
    expect(j.polls.map((p: { at: string }) => p.at)).toEqual([
      "2026-03-04T10:15:30.000Z",
      "2026-03-04T10:10:30.000Z",
      "2026-03-04T10:05:30.000Z",
    ]);
    expect(j.polls[1]).toMatchObject({
      result: "failed",
      reason: "the command exited with code 3",
    });
    expect(j.polls[0].refused).toEqual([
      { key: "d", reason: expect.stringContaining('ticket "../up"') },
    ]);
  });

  it("fails with the automations that have a poll trigger for a name that is none (AC7)", async () => {
    const t = await setup();
    const r = await t.triggers("nope");
    expect(r.code).toBe(2);
    expect(r.err).toContain(
      "nope is no automation with a poll trigger; the automations with a poll trigger: inbox",
    );
  });

  it("refuses a --limit that is not a whole number of at least 1", async () => {
    const t = await setup();
    const r = await t.triggers("inbox", "--limit", "0");
    expect(r.code).toBe(2);
    expect(r.err).toContain("--limit takes a whole number of at least 1");
  });
});

/** Makes the next polls of `inbox` fail (exit code 3) or succeed. */
const failing = (dir: string, fail: boolean) =>
  writeFileSync(join(dir, "exit.txt"), fail ? "3" : "0");

describe("ofs triggers --failed: the triggers whose last poll failed", () => {
  it("lists only the trigger whose last poll failed and exits with 1, also with --json (X-triggers-failed AC1)", async () => {
    const t = await setup({ quiet: true });
    t.items(item("a"));
    failing(t.dir, true);
    await t.poll();
    const all = await t.triggers();
    expect(all.out).toContain("  quiet  schedule");
    expect(all.out).toContain("  inbox  schedule");

    const r = await t.triggers("--failed");
    expect(r.code, r.err).toBe(1);
    expect(r.out).toContain("trigger-factory\n");
    expect(r.out).toContain("  inbox  schedule */5 * * * *");
    expect(r.out).toContain("failed: the command exited with code 3");
    expect(r.out).not.toContain("quiet");
    expect(r.out).not.toContain("no trigger's last poll failed");

    const j = await t.triggers("--failed", "--json");
    expect(j.code, j.err).toBe(1);
    const view = JSON.parse(j.out);
    expect(view.factories).toHaveLength(1);
    expect(
      view.factories[0].triggers.map(
        (x: { automation: string }) => x.automation,
      ),
    ).toEqual(["inbox"]);
  });

  it("says no trigger's last poll failed and exits with 0 when every last poll succeeded or none polled (X-triggers-failed AC2)", async () => {
    const t = await setup({ quiet: true });
    const never = await t.triggers("--failed");
    expect(never.code, never.err).toBe(0);
    expect(never.out).toContain("no trigger's last poll failed\n");
    expect(never.out).not.toContain("schedule");

    t.items(item("a"));
    failing(t.dir, true);
    await t.poll();
    failing(t.dir, false);
    await t.poll();
    const ok = await t.triggers("--failed");
    expect(ok.code, ok.err).toBe(0);
    expect(ok.out).toContain("no trigger's last poll failed\n");
    const j = await t.triggers("--failed", "--json");
    expect(j.code, j.err).toBe(0);
    expect(JSON.parse(j.out).factories).toEqual([]);
  });

  it("says how many polls in a row failed, and 'at least' when every kept poll failed (X-triggers-failed AC3)", async () => {
    const t = await setup();
    t.items(item("a"));
    await t.poll();
    failing(t.dir, true);
    await t.poll();
    await t.poll();
    await t.poll();
    for (const args of [[], ["--failed"]]) {
      const r = await t.triggers(...args);
      expect(r.out).toContain(
        "    last poll: 2026-03-04T10:20:30.000Z  failed: the command exited with code 3",
      );
      expect(r.out).toContain("\n    failed 3 polls in a row\n");
      expect(r.out).not.toContain("at least");
      const j = JSON.parse((await t.triggers(...args, "--json")).out);
      expect(j.factories[0].triggers[0]).toMatchObject({
        failedInRow: 3,
        failedInRowAtLeast: false,
      });
    }

    const all = await setup();
    failing(all.dir, true);
    all.items(item("a"));
    await all.poll();
    await all.poll();
    const r = await all.triggers();
    expect(r.out).toContain("\n    failed at least 2 polls in a row\n");
    const j = JSON.parse((await all.triggers("--json")).out);
    expect(j.factories[0].triggers[0]).toMatchObject({
      failedInRow: 2,
      failedInRowAtLeast: true,
    });
  });

  it("gives a trigger whose last poll succeeded, or that never polled, a count of 0 and no line", async () => {
    const t = await setup({ quiet: true });
    t.items(item("a"));
    await t.poll();
    const r = await t.triggers();
    expect(r.out).not.toContain("in a row");
    const j = JSON.parse((await t.triggers("--json")).out);
    for (const trigger of j.factories[0].triggers)
      expect(trigger).toMatchObject({
        failedInRow: 0,
        failedInRowAtLeast: false,
      });
  });

  it("keeps the exit code 0 without --failed when a last poll failed (X-triggers-failed AC4)", async () => {
    const t = await setup();
    t.items(item("a"));
    failing(t.dir, true);
    await t.poll();
    for (const args of [[], ["--json"]]) {
      const r = await t.triggers(...args);
      expect(r.code, r.err).toBe(0);
    }
    expect((await t.triggers()).out).toContain(
      "failed at least 1 poll in a row",
    );
  });

  it("refuses --failed with an automation's name (X-triggers-failed AC5)", async () => {
    const t = await setup();
    const r = await t.triggers("inbox", "--failed");
    expect(r.code).toBe(2);
    expect(r.err).toContain(
      "error: --failed cannot be combined with an automation (inbox)",
    );
    expect(r.out).toBe("");
  });
});

describe("ofs triggers: reads only (AC5)", () => {
  it("runs no poll, starts no task and does not write the store, also when a poll is long overdue", async () => {
    const t = await setup();
    t.items(item("a"));
    await t.poll();
    t.items(item("a"), item("x"), item("y"));
    const paths = factoryPaths(
      { name: "trigger-factory", root: t.dir },
      {
        OFS_HOME: t.home,
      },
    );
    const digest = () => {
      const hash = createHash("sha256").update(readFileSync(paths.stateDb));
      const wal = `${paths.stateDb}-wal`;
      if (existsSync(wal)) hash.update(readFileSync(wal));
      return hash.digest("hex");
    };
    const count = () => {
      const s = Store.openReadOnly(paths);
      try {
        return {
          tasks: s.listTasks().length,
          polls: s.polls().length,
          armed: s.armedAt("inbox"),
        };
      } finally {
        s.close();
      }
    };
    const before = { runs: t.runs(), db: digest(), ...count() };
    // A day later, with a runtime process alive: the trigger is due, and only ofs start polls it.
    t.later();
    t.running();
    for (const args of [[], ["--json"], ["inbox"], ["inbox", "--json"]])
      expect((await t.triggers(...args)).code).toBe(0);
    expect({ runs: t.runs(), db: digest(), ...count() }).toEqual(before);
  });
});
