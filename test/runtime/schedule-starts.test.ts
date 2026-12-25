/**
 * Schedules that start a task, and running an automation now (docs/execution.md): at a due time
 * one task starts with the automation's text and stage, once over a restart and with two runners,
 * late once after a time without a runner, and never for an automation its file switches off. The
 * clock is the runtime's, fixed and moved by hand; no test sleeps or reads the real clock.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { PollScheduler } from "../../src/runtime/triggers.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp("file");

const HOUR = 3_600_000;
const NAME = "schedule-factory";

interface Written {
  cron?: string;
  enabled?: false;
  body?: string;
  /** More frontmatter, each line ended. */
  extra?: string;
}

/** The automation `nightly` as its file has it: by default at every full hour. */
const file = ({
  cron = "0 * * * *",
  enabled,
  body = "Tidy the shelves.\n\nLeave the labels.",
  extra = "",
}: Written = {}) =>
  [
    "---",
    ...(enabled === false ? ["enabled: false"] : []),
    "triggers:",
    "  - provider: schedule",
    "    event: cron_fired",
    "    schedule:",
    `      cron: "${cron}"`,
    `${extra}---`,
    body,
    "",
  ].join("\n");

/** A registered factory with one scheduled automation, and a runner that has seen it at 10:00:30. */
async function setup(first: Written = {}) {
  const home = temp("home");
  const dir = writeFactory(temp("factory"), { name: NAME, repositories: [] });
  const folder = join(dir, "automations", "nightly");
  mkdirSync(folder, { recursive: true });
  const write = (written: Written = {}) =>
    writeFileSync(join(folder, "automation.md"), file(written));
  write(first);
  await registerFactory(dir, { env: homeEnv(home) });
  const drivers = fakeDrivers();
  let now = Date.parse("2026-03-04T10:00:30Z");
  const runtime = { now: () => now, pollMs: 1 };
  const ofs = (args: string[], env?: NodeJS.ProcessEnv) =>
    cli(args, {
      home,
      cwd: dir,
      driverFactory: drivers.factory,
      runtime,
      ...(env !== undefined && { env }),
    });
  /** A runner that is started, does what there is to do, and ends. */
  const runner = async () => {
    const r = await ofs(["start", "--drain"]);
    expect(r.code, r.out + r.err).toBe(0);
    return r.out;
  };
  const read = <T>(fn: (store: Store) => T): T => {
    const store = Store.open(
      { name: NAME, root: dir },
      { env: { OFS_HOME: home } },
    );
    try {
      return fn(store);
    } finally {
      store.close();
    }
  };
  /** The `task.created` of every task, oldest first. */
  const created = () =>
    read((store) =>
      store
        .listTasks()
        .map((task) =>
          store.events(task.id).find((e) => e.type === "task.created"),
        )
        .map((event) => present(event, "a task.created")),
    );
  await runner();
  return {
    home,
    dir,
    ofs,
    runner,
    read,
    created,
    write,
    pass: (ms: number) => {
      now += ms;
    },
    clock: () => now,
    records: () => read((s) => s.recentPolls("nightly", 20).polls),
  };
}

describe("schedules: a due time", () => {
  it("starts one task with the automation's request and stage, and the record names the automation (AC1)", async () => {
    const t = await setup({ extra: "stage: report\n" });
    expect(t.created()).toEqual([]);
    t.pass(HOUR);
    const out = await t.runner();
    const [event, ...rest] = t.created();
    expect(rest).toEqual([]);
    expect(event?.payload).toMatchObject({
      request: "Tidy the shelves.\n\nLeave the labels.",
      trigger: {
        automation: "nightly",
        key: "2026-03-04T11:00:00.000Z",
        by: "schedule",
      },
      actor: { kind: "runtime" },
    });
    const taskId = event?.taskId ?? "";
    expect(out).toContain(
      `schedule ${NAME}/nightly, due 2026-03-04T11:00:00.000Z: started ${taskId}`,
    );
    // At its stage, and not at the blueprint's start.
    expect(t.read((s) => s.visits(taskId))).toEqual({ report: 1 });
    expect(t.records()).toEqual([
      expect.objectContaining({
        ran: "task",
        result: "ok",
        started: [{ key: "2026-03-04T11:00:00.000Z", taskId }],
      }),
    ]);
    const shown = await t.ofs(["show", taskId]);
    expect(shown.out).toContain(
      "started by: automation nightly, its schedule due 2026-03-04T11:00:00.000Z\n",
    );
  });

  it("starts one late task for all the times missed while no runner was on (AC2)", async () => {
    const t = await setup();
    t.pass(30 * HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(1);
    // The next one is the next full hour, not the missed ones.
    await t.runner();
    expect(t.created()).toHaveLength(1);
    t.pass(HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(2);
  });

  it("starts one task when the runner is restarted, and one with two runners at once (AC3)", async () => {
    const t = await setup();
    t.pass(HOUR);
    await t.runner();
    await t.runner();
    expect(t.created()).toHaveLength(1);

    t.pass(HOUR);
    const open = () => {
      const one = openRuntime({
        env: personEnv({ OFS_HOME: t.home }),
        now: t.clock,
        onNotice: () => {},
      });
      closeBeforeRemoval(() => one.close());
      return one;
    };
    const runners = [open(), open()].map((one) => {
      const entry = present(one.config().factories[0], "the factory");
      const lines: string[] = [];
      const polls = new PollScheduler(
        one,
        (line) => lines.push(line),
        () => {},
      );
      return { lines, look: () => polls.look(entry, one.store(entry)) };
    });
    await Promise.all(runners.map(({ look }) => look()));
    await Promise.all(runners.map(({ look }) => look()));
    expect(t.created()).toHaveLength(2);
    expect(t.records()).toHaveLength(2);
    // One said it started the task, the other said nothing.
    expect(runners.flatMap(({ lines }) => lines)).toHaveLength(1);
  });

  it("starts nothing for an automation its file switches off, nor late when it is on again (AC4)", async () => {
    const t = await setup({ enabled: false });
    t.pass(5 * HOUR);
    await t.runner();
    expect(t.created()).toEqual([]);
    t.write();
    t.pass(60_000);
    await t.runner();
    expect(t.created()).toEqual([]);
    // Switched off after it was on: what passes meanwhile is not late either.
    t.write({ enabled: false });
    t.pass(5 * HOUR);
    await t.runner();
    t.write();
    await t.runner();
    expect(t.created()).toEqual([]);
    t.pass(HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("counts a schedule that was written anew from when the runner sees it", async () => {
    const t = await setup();
    t.write({ cron: "*/10 * * * *" });
    t.pass(5 * HOUR);
    await t.runner();
    expect(t.created()).toEqual([]);
    t.pass(10 * 60_000);
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("records a start that is refused with its reason, and tries again only at the next time", async () => {
    const t = await setup({ body: "" });
    t.pass(HOUR);
    const out = await t.runner();
    expect(out).toContain("nothing started: its file has no text");
    await t.runner();
    expect(t.records()).toEqual([
      expect.objectContaining({
        ran: "task",
        result: "failed",
        started: [],
        reason: expect.stringContaining("no text under the frontmatter"),
      }),
    ]);
    t.write();
    t.pass(HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });
});

describe("running an automation now", () => {
  it("starts the task at the runner's next look, and records who asked, also when it is off (AC5)", async () => {
    const t = await setup({ enabled: false });
    const asked = await t.ofs(["triggers", "run", "nightly"]);
    expect(asked.code, asked.err).toBe(0);
    expect(asked.out).toContain(
      `${NAME}/nightly: one task asked for 2026-03-04T10:00:30.000Z by `,
    );
    await t.runner();
    const [event, ...rest] = t.created();
    expect(rest).toEqual([]);
    expect(event?.payload).toMatchObject({
      trigger: {
        automation: "nightly",
        key: "2026-03-04T10:00:30.000Z",
        by: "asked",
      },
      actor: { kind: "person", via: "cli" },
    });
    expect(t.records()).toEqual([
      expect.objectContaining({
        ran: "task",
        asked: expect.objectContaining({ kind: "person", via: "cli" }),
      }),
    ]);
    // Asked once, run once.
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("says that nothing starts until a runner is on, and keeps one request for two (AC6)", async () => {
    const t = await setup();
    const first = await t.ofs(["triggers", "run", "nightly"]);
    expect(first.out).toContain(
      "no runner is running: nothing starts until one is on; start one with: ofs start\n",
    );
    expect(t.created()).toEqual([]);
    t.pass(1000);
    const again = await t.ofs(["triggers", "run", "nightly", "--json"]);
    expect(JSON.parse(again.out)).toMatchObject({
      automation: "nightly",
      does: "task",
      kept: false,
      runnerAlive: false,
      ask: { at: "2026-03-04T10:00:30.000Z" },
    });
    const listed = await t.ofs(["triggers", "nightly"]);
    expect(listed.out).toContain("asked for 2026-03-04T10:00:30.000Z by ");
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("polls once for an automation with a poll, off or not due, and records who asked (AC5)", async () => {
    const t = await setup({
      enabled: false,
      extra: "x-ofs:\n  poll:\n    run: node list.mjs\n",
    });
    writeFileSync(
      join(t.dir, "list.mjs"),
      `console.log(JSON.stringify({ key: "a", request: "Do a." }));\n`,
    );
    const asked = await t.ofs(["triggers", "run", "nightly"]);
    expect(asked.out).toContain("one poll asked for");
    await t.runner();
    expect(t.created().map((e) => e.payload)).toMatchObject([
      { trigger: { automation: "nightly", key: "a" } },
    ]);
    await t.runner();
    expect(t.records()).toEqual([
      expect.objectContaining({
        items: 1,
        asked: expect.objectContaining({ kind: "person" }),
      }),
    ]);
  });

  it("lets an agent ask for one that is on, as an agent, and refuses it one that is off", async () => {
    const t = await setup();
    const agent = { ...personEnv(), CLAUDECODE: "1" };
    const on = await t.ofs(["triggers", "run", "nightly"], agent);
    expect(on.code, on.err).toBe(0);
    await t.runner();
    expect(t.created().map((e) => e.payload)).toMatchObject([
      { actor: { kind: "agent" } },
    ]);
    t.write({ enabled: false });
    const off = await t.ofs(["triggers", "run", "nightly"], agent);
    expect(off.code).toBe(2);
    expect(off.err).toContain("only a person runs such an automation");
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("does not run for an agent one that was switched off while the request waited", async () => {
    const t = await setup();
    await t.ofs(["triggers", "run", "nightly"], {
      ...personEnv(),
      CLAUDECODE: "1",
    });
    t.write({ enabled: false });
    const out = await t.runner();
    expect(out).toContain("only a person runs such an automation");
    expect(t.created()).toEqual([]);
    expect(t.records()).toEqual([
      expect.objectContaining({ result: "failed" }),
    ]);
  });

  it("names the automations there are for a name that is none", async () => {
    const t = await setup();
    const r = await t.ofs(["triggers", "run", "weekly"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(
      `weekly is no automation of ${NAME}; it has: nightly`,
    );
  });

  it("records a request for an automation that is gone, and starts nothing", async () => {
    const t = await setup();
    t.read((s) =>
      s.automations.ask("gone", t.clock(), {
        kind: "person",
        name: "sam",
        via: "cli",
      }),
    );
    expect(await t.runner()).toContain("have no such automation");
    expect(t.read((s) => s.recentPolls("gone", 5).polls)).toEqual([
      expect.objectContaining({ result: "failed" }),
    ]);
    expect(t.read((s) => s.automations.asks())).toEqual([]);
  });
});
