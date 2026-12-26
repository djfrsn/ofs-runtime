/**
 * A task that goes first, from its automation to its run (docs/execution.md, "Poll triggers"):
 * `x-ofs.poll.urgent` in the automation's file makes the tasks it starts take the next run slot,
 * the log says how long a task waited for one, and nothing but that file sets it. The agent is
 * scripted and the clock is the test's own.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import type { TaskTrigger } from "../../src/exec/event-payloads.js";
import type { JsonObject } from "../../src/model/types.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { startTask, type StartOptions } from "../../src/runtime/api.js";
import { MachineState } from "../../src/runtime/machine.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { slotRequestOf } from "../../src/runtime/slot-request.js";
import { connect, homeEnv } from "../mcp/helpers.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/**
 * Two factories on one machine: `plain-factory`, read first, and `mend-factory`, whose automation
 * starts a task for each line of `items.jsonl` every five minutes.
 */
async function setup(poll: string) {
  const home = temp("home");
  const env = homeEnv(home);
  const plain = writeFactory(temp("plain"), {
    name: "plain-factory",
    repositories: [],
  });
  const mend = writeFactory(temp("mend"), {
    name: "mend-factory",
    repositories: [],
  });
  mkdirSync(join(mend, "automations", "inbox"), { recursive: true });
  writeFileSync(
    join(mend, "automations", "inbox", "automation.md"),
    `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  poll:\n    run: node list.mjs\n${poll}---\n`,
  );
  writeFileSync(
    join(mend, "list.mjs"),
    'import { readFileSync } from "node:fs";\nprocess.stdout.write(readFileSync(new URL("items.jsonl", import.meta.url), "utf8"));\n',
  );
  await registerFactory(plain, { env });
  await registerFactory(mend, { env });
  updateConfig(env, (c) => {
    c.limits.parallelRuns = 1;
  });
  const clock = { now: Date.parse("2026-03-04T10:00:30Z") };
  const now = () => clock.now;
  const drivers = fakeDrivers();
  const options = {
    home,
    driverFactory: drivers.factory,
    runtime: { now, timing: { now }, pollMs: 2 },
  };
  const start = () => cli(["start", "--drain"], options);
  /** Has the automation start a task for one item, given as the line its command prints. */
  const item = (line: JsonObject) =>
    writeFileSync(join(mend, "items.jsonl"), `${JSON.stringify(line)}\n`);
  // The first look arms the trigger: it is due at 10:05.
  expect((await start()).code).toBe(0);
  return { home, env, clock, options, start, item };
}

/** Holds the machine's only slot, as a task of another process would. */
function holdSlot(home: string, now: () => number) {
  const machine = MachineState.open({ OFS_HOME: home }, { now });
  closeBeforeRemoval(() => machine.close());
  const request = { factoryId: "other", taskId: "t-other", limit: 1 };
  return present(machine.tryAcquireSlot(request), "the only slot");
}

/** Resolves once an urgent task waits for a slot, and says which. */
async function urgentWaiter(home: string): Promise<string> {
  const db = new DatabaseSync(join(home, "runtime.db"), { readOnly: true });
  try {
    return await vi.waitFor(
      () => {
        const row = db.prepare("SELECT task_id FROM urgent_waiters").get();
        return String(present(row, "an urgent task that waits")["task_id"]);
      },
      { timeout: 10_000, interval: 5 },
    );
  } finally {
    db.close();
  }
}

describe("a task whose automation says that it goes first", () => {
  it("runs before a task of another factory that waited longer; the log says how long each waited", async () => {
    const t = await setup("    urgent: true\n");
    const queued = await cli(
      ["run", "Ordinary.", "--factory", "plain-factory", "--detach"],
      t.options,
    );
    const ordinary = taskIdFrom(queued.out);
    t.item({ key: "red", request: "Mend it." });
    t.clock.now += 5 * 60_000;
    const slot = holdSlot(t.home, () => t.clock.now);
    const started = t.start();
    const urgent = await urgentWaiter(t.home);
    expect(urgent).not.toBe(ordinary);

    // While it waits, both commands say that it goes first, and say it of no other.
    const shown = await cli(["show", urgent], t.options);
    expect(shown.out).toContain(
      "  goes first: for a run slot and in the work pool (x-ofs.poll.urgent of automation inbox)\n",
    );
    const listed = await cli(["tasks"], t.options);
    expect(listed.out.match(/^ {2}goes first$/gm)).toHaveLength(1);
    expect(listed.out).toMatch(new RegExp(`${urgent}.*\n {2}goes first\n`));
    expect((await cli(["show", ordinary], t.options)).out).not.toContain(
      "goes first",
    );

    t.clock.now += 4_000;
    slot.release();
    const { code, out, err } = await started;
    expect(code, out + err).toBe(0);
    const running = [...out.matchAll(/^running \S+ (t-\w+) /gm)];
    expect(running.map((m) => m[1])).toEqual([urgent, ordinary]);
    for (const id of [urgent, ordinary]) {
      const log = await cli(["log", id], t.options);
      expect(log.out).toContain("waited 4.0s for a run slot");
    }
  });

  it("gets the slot from `ofs run` of another process too", async () => {
    const t = await setup("");
    const slot = holdSlot(t.home, () => t.clock.now);
    const order: string[] = [];
    const run = (name: string, trigger?: TaskTrigger) => {
      const rt = openRuntime({
        env: t.env,
        timing: { now: () => t.clock.now },
        pollMs: 2,
        driverFactory: () => {
          const agent = new FakeAgent(scriptTable(sampleRules()));
          return {
            runTurn: (request) => {
              order.push(name);
              return agent.runTurn(request);
            },
            close: () => agent.close(),
          };
        },
      });
      closeBeforeRemoval(() => rt.close());
      const waited: string[] = [];
      const options: StartOptions = {
        request: name,
        factory: "plain-factory",
        onWait: (message) => waited.push(message),
      };
      if (trigger !== undefined) options.trigger = trigger;
      const done = startTask(rt, options);
      const waits = () =>
        vi.waitFor(() => expect(waited).toHaveLength(1), { timeout: 10_000 });
      return { waits, done };
    };
    const ordinary = run("ordinary");
    await ordinary.waits();
    const urgent = run("urgent", {
      automation: "inbox",
      key: "red",
      urgent: true,
    });
    await urgent.waits();
    expect(order).toEqual([]);
    slot.release();
    for (const one of [urgent, ordinary])
      expect((await one.done).outcome?.status).toBe("waiting_gate");
    expect([...new Set(order)]).toEqual(["urgent", "ordinary"]);
  });

  it("says nothing of a wait that was none, and nothing once the task has ended", async () => {
    const t = await setup("    urgent: true\n");
    t.item({ key: "red", request: "Mend it." });
    t.clock.now += 5 * 60_000;
    const { out } = await t.start();
    const id = present(/started (t-\w+) \(red\)/.exec(out)?.[1], "the task");
    const log = await cli(["log", id], t.options);
    expect(log.out).toContain("runner started");
    expect(log.out).not.toContain("run slot");
    expect((await cli(["show", id], t.options)).out).toContain("goes first");
    const cancelled = await cli(["cancel", id], t.options);
    expect(cancelled.code, cancelled.err).toBe(0);
    for (const command of [["show", id], ["tasks"]]) {
      const { out: text } = await cli(command, t.options);
      expect(text).toContain(id);
      expect(text).not.toContain("goes first");
    }
  });
});

/** The words by which something that is not the automation's file might ask to go first. */
const CLAIM = {
  urgent: true,
  trigger: { automation: "inbox", key: "red", urgent: true },
  "x-ofs": { poll: { urgent: true }, urgent: true },
};

/** Whether the runtime would ask for the task's slot as for one that goes first. */
function goesFirst(env: NodeJS.ProcessEnv, taskId: string): boolean {
  const rt = openRuntime({ env });
  closeBeforeRemoval(() => rt.close());
  const { factories, limits } = rt.config();
  const entry = factories.find((f) => rt.store(f).getTask(taskId));
  const known = present(entry, `the factory of ${taskId}`);
  const request = slotRequestOf(known, rt.store(known), taskId, limits);
  return request.urgent === true;
}

describe("who can make a task go first", () => {
  it("the automation's file; not an item its command lists", async () => {
    for (const [poll, first] of [
      ["    urgent: true\n", true],
      ["    urgent: false\n", false],
      ["", false],
    ] as const) {
      const t = await setup(poll);
      t.item({ key: "red", request: "Mend it.", ...CLAIM });
      t.clock.now += 5 * 60_000;
      const { out } = await t.start();
      const id = present(/started (t-\w+) \(red\)/.exec(out)?.[1], "the task");
      expect(goesFirst(t.env, id), poll).toBe(first);
    }
  });

  it("not a request, nor what a stage answers", async () => {
    const t = await setup("");
    const drivers = fakeDrivers([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done(
          { summary: "wrote change.txt", ...CLAIM },
          { files: { "change.txt": "ready\n" } },
        ),
      },
    ]);
    const { out, err } = await cli(
      ["run", JSON.stringify(CLAIM), "--factory", "plain-factory"],
      { ...t.options, driverFactory: drivers.factory },
    );
    const id = taskIdFrom(out + err);
    // The answer was taken as the stage's output, and the task is at the gate after it.
    expect((await cli(["show", id], t.options)).out).toContain("waiting_gate");
    expect(goesFirst(t.env, id)).toBe(false);
  });

  it("not `ofs run` or the MCP server in an agent's session", async () => {
    const t = await setup("");
    const env = { OFS_AGENT_SESSION: "t-other:implementer" };
    const run = (...flags: string[]) =>
      cli(
        [
          "run",
          "Me first.",
          "--factory",
          "plain-factory",
          "--detach",
          ...flags,
        ],
        { ...t.options, env },
      );
    const refused = await run("--urgent");
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain("unknown option '--urgent'");
    expect(goesFirst(t.env, taskIdFrom((await run()).out))).toBe(false);
    const mcp = await connect({ home: t.home, spawnPid: process.pid });
    try {
      const asked = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Me first.",
        factory: "plain-factory",
        ...CLAIM,
      });
      // Refused for the fields it does not know, or started without them.
      const id = /t-[a-z0-9]{6}/.exec(asked.text)?.[0];
      expect(id === undefined ? asked.isError : !goesFirst(t.env, id)).toBe(
        true,
      );
    } finally {
      await mcp.close();
    }
  });
});
