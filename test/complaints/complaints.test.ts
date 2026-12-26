/**
 * Complaints from an agent's result to a person's decision (docs/complaints.md): what is asked and
 * kept, the groups, and `ofs complaints` with `dismiss` and `fix`. Scripted agents, a scratch home,
 * no model.
 */
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { startAppServer } from "../../src/app/server/server.js";
import { newEvent, type OfsEvent } from "../../src/exec/events.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { Json, TurnRequest } from "../../src/model/types.js";
import { registerFactory } from "../../src/registry/registry.js";
import { fixComplaints } from "../../src/runtime/human.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  cli,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http, PAGE_ROOT } from "../ui/helpers.js";
import { outbound } from "./outbound.js";

const temp = useTemp("file");
const NAME = "complaint-factory";

const FLAKY = {
  what: "test/cart.test.ts fails one time in 5",
  how: "npx vitest run test/cart.test.ts, 5 times",
  cost: "3 runs, 10 minutes",
};
const STALE = {
  what: "docs/api.md names a script that is gone",
  how: "Run the command under Setup.",
  cost: "2 turns",
};

const Listed = z.object({
  factory: z.object({ id: z.string() }),
  asked: z.boolean(),
  away: z.number(),
  groups: z.array(
    z.looseObject({
      id: z.string(),
      about: z.object({ kind: z.string(), name: z.string() }),
      reports: z.number(),
      tasks: z.number(),
      costs: z.array(z.string()),
      dismissed: z.looseObject({ reason: z.string().optional() }).optional(),
      fix: z.looseObject({ taskId: z.string(), state: z.string() }).optional(),
    }),
  ),
});

/** What the implementer gives beside its outputs, and the files it leaves, for one turn. */
interface Said {
  complaints?: Json;
  files?: Record<string, string>;
}

type Script = (turn: TurnRequest) => Said;
const SILENT: Script = () => ({});

/** The check of the factory's stage asks for this file. */
const READY = { "change.txt": "ready\n" };

/** A registered factory, and a person at a terminal in its folder. */
async function setup(factoryExtra = "") {
  const home = temp("home");
  const dir = writeFactory(temp("factory"), {
    name: NAME,
    repositories: [],
    factoryExtra,
  });
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(dir, { env });
  let say = SILENT;
  let now = Date.parse("2026-03-04T10:00:00Z");
  const calls: TurnRequest[] = [];
  const agent = scriptTable([
    {
      kind: "stage",
      stage: "implement",
      reply: (turn) => {
        calls.push(turn);
        const { complaints, files = READY } = say(turn);
        const result = { status: "done", outputs: { summary: "done" } };
        return {
          result: complaints === undefined ? result : { ...result, complaints },
          files,
        };
      },
    },
    { kind: "stage", stage: "report", reply: reply.done({ report: "ok" }) },
  ]);
  const ofs = (args: string[], extra: NodeJS.ProcessEnv = {}) =>
    cli(args, {
      home,
      cwd: dir,
      driverFactory: () => new FakeAgent(agent),
      runtime: { now: () => now, pollMs: 1 },
      env: extra,
    });
  const read = <T>(fn: (store: Store) => T): T => {
    const store = Store.open({ name: NAME, root: dir }, { env });
    try {
      return fn(store);
    } finally {
      store.close();
    }
  };
  /** Runs a task up to its gate with this script; its id. */
  const run = async (script: Script, ...flags: string[]) => {
    now += 60_000;
    say = script;
    return taskIdFrom((await ofs(["run", "Change it", ...flags])).out);
  };
  const list = async () => {
    const r = await ofs(["complaints", "--json"]);
    expect(r.code, r.err).toBe(0);
    return parseJson(Listed, r.out);
  };
  return {
    dir,
    env,
    calls,
    ofs,
    read,
    run,
    list,
    task: (complaints?: Json) =>
      run(() => (complaints === undefined ? {} : { complaints })),
    events: (id: string): OfsEvent[] => read((store) => store.events(id)),
    tasks: () => read((store) => store.listTasks().map(({ id }) => id)),
    /** Writes what a landing leaves in the log of a task (docs/delivery.md, "Landing"). */
    land: (id: string) => {
      const outputs = { result: "merged" };
      read((store) =>
        store.append(
          id,
          [
            newEvent("output.accepted", { visit: 1, attempt: 1, outputs }),
            newEvent("task.completed", { result: {} }),
            newEvent("step.committed", {
              step: "task.completed",
              position: store.getPosition(id),
              status: "completed",
            }),
          ],
          { runId: `${id}/root`, stage: "land" },
        ),
      );
    },
    /** The id of the first group of the list. */
    group: async () => present((await list()).groups[0], "a group").id,
  };
}

const reported = (events: OfsEvent[]) =>
  events.flatMap((e) => (e.type === "complaint.reported" ? [e.payload] : []));

/** The types of the events besides the complaints: where a task went. */
const course = (events: OfsEvent[]) =>
  events
    .map(({ type }) => type)
    .filter((type) => !type.startsWith("complaint."));

describe("what an agent says when its work is done", () => {
  it("is in the task's record, and the task goes on as without it (AC1)", async () => {
    const t = await setup();
    const quiet = await t.task();
    const loud = await t.task([FLAKY, STALE]);
    const events = t.events(loud);
    expect(reported(events)).toEqual([
      { visit: 1, ...FLAKY },
      { visit: 1, ...STALE },
    ]);
    const first = events.find((e) => e.type === "complaint.reported");
    expect(first).toMatchObject({ stage: "implement", worker: "implementer" });
    expect(course(events)).toEqual(course(t.events(quiet)));
    const accepted = events.find((e) => e.type === "output.accepted");
    expect(accepted?.payload).toMatchObject({ outputs: { summary: "done" } });
    expect((await t.ofs(["log", loud])).out).toContain(
      `complaint: "${FLAKY.what}"`,
    );
    expect((await t.ofs(["verify", loud])).code).toBe(0);
  });

  it("is cut to the first two whole ones, without another turn (AC2)", async () => {
    const t = await setup();
    const three = await t.task([FLAKY, STALE, { ...FLAKY, what: "a third" }]);
    expect(reported(t.events(three)).map(({ what }) => what)).toEqual([
      FLAKY.what,
      STALE.what,
    ]);
    const part = { what: "no more than this" };
    const one = await t.task([part, "text", { ...FLAKY, cost: 5 }, STALE]);
    expect(reported(t.events(one))).toEqual([{ visit: 1, ...STALE }]);
    const none = await t.task(part);
    expect(reported(t.events(none))).toEqual([]);
    expect(t.calls).toHaveLength(3);
    for (const id of [three, one, none])
      expect(course(t.events(id))).not.toContain("output.rejected");
  });

  it("is listed under its kind, or under something else (AC1)", async () => {
    const t = await setup();
    const known = { ...FLAKY, kind: "slow-or-flaky-test" };
    await t.task([known, { ...STALE, kind: "no such kind" }]);
    await t.task([{ ...STALE, what: "The build is old", kind: 7 }]);
    const { out } = await t.ofs(["complaints"]);
    expect(out).toMatch(/cart\.test\.ts\n.*kind: Slow or unreliable test/);
    expect(out.match(/kind: Something else/g)).toHaveLength(2);
    expect(t.calls).toHaveLength(2);
  });

  it("is recorded once when the stage is asked again, and names a file without the task's folder", async () => {
    const t = await setup();
    // The first result fails the stage's check, so the agent gives the whole result again.
    const id = await t.run(({ cwd, meta }) => ({
      complaints: [{ ...FLAKY, what: `${join(cwd, "a.ts")} is stale` }],
      files: meta.attempt === 1 ? {} : READY,
    }));
    const events = t.events(id);
    expect(events.filter((e) => e.type === "check.ran")).toHaveLength(2);
    expect(reported(events).map(({ what }) => what)).toEqual(["a.ts is stale"]);
  });

  it("is asked for by default, and not in a factory that turned it off (AC8)", async () => {
    const on = await setup();
    await on.task([FLAKY]);
    expect(on.calls[0]?.prompt).toMatch(/slowed you down\?[^]*`setup`/);
    expect((await on.list()).asked).toBe(true);

    const off = await setup("x-ofs:\n  complaints: false\n");
    const id = await off.task([FLAKY]);
    expect(off.calls[0]?.prompt).not.toMatch(/complaints|slowed/i);
    expect(reported(off.events(id))).toEqual([]);
    expect((await off.list()).asked).toBe(false);
    expect((await off.ofs(["complaints"])).out).toContain("are not asked");
  });
});

describe("ofs register", () => {
  it("says whether the agents are asked, and how to turn it off (AC8)", async () => {
    const on = await setup();
    expect((await on.ofs(["register", on.dir])).out).toMatch(
      /complaints: agents are asked .*set x-ofs\.complaints: false/,
    );
    const off = await setup("x-ofs:\n  complaints: false\n");
    expect((await off.ofs(["register", off.dir])).out).toContain(
      "complaints: agents are not asked",
    );
  });
});

describe("ofs complaints", () => {
  it("says that there are none (AC7)", async () => {
    const t = await setup();
    const none = { code: 0, out: `no complaints in ${NAME}\n` };
    // Before the factory has any state, and after a task without a complaint.
    expect(await t.ofs(["complaints"])).toMatchObject(none);
    await t.task();
    expect(await t.ofs(["complaints"])).toMatchObject(none);
  });

  it("lists one group for a failing test two tasks report with other numbers, most reported first (AC3)", async () => {
    const t = await setup();
    const first = await t.task([STALE, FLAKY]);
    const again = "3 of 20 runs of test/cart.test.ts fail";
    const second = await t.task([{ ...FLAKY, what: again, cost: "4 runs" }]);
    const { groups } = await t.list();
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      about: { kind: "file", name: "test/cart.test.ts" },
      reports: 2,
      tasks: 2,
      costs: [FLAKY.cost, "4 runs"],
      firstAt: "2026-03-04T10:01:00.000Z",
      lastAt: "2026-03-04T10:02:00.000Z",
    });
    const { out } = await t.ofs(["complaints"]);
    expect(out).toContain("2 reports, 2 tasks  test/cart.test.ts");
    expect(out.indexOf("cart.test.ts")).toBeLessThan(out.indexOf("api.md"));
    const one = await t.ofs(["complaints", await t.group()]);
    for (const text of [first, second, FLAKY.how, again])
      expect(one.out).toContain(text);
    expect((await t.ofs(["complaints", "c-00000000"])).code).toBe(2);
  });

  it("starts no task and opens no gate when nobody chooses anything (AC4)", async () => {
    const t = await setup();
    const id = await t.task([FLAKY, STALE]);
    const events = t.events(id);
    await t.ofs(["complaints"]);
    // A runner that does what there is to do finds nothing: the task waits at its own gate.
    expect((await t.ofs(["start", "--drain"])).code).toBe(0);
    expect(t.tasks()).toEqual([id]);
    expect(t.events(id)).toEqual(events);
    expect(events.filter((e) => e.type === "gate.opened")).toHaveLength(1);
  });

  it("sends nothing anywhere: no connection, and no program that a task without complaints does not start (AC4)", async () => {
    const t = await setup();
    const day = (complaints?: Json) =>
      outbound(async () => {
        await t.task(complaints);
        await t.ofs(["complaints"]);
        await t.ofs(["start", "--drain"]);
      });
    const quiet = await day();
    // The stage's check is a program: what a day starts is seen.
    expect(quiet.programs).not.toEqual([]);
    expect(await day([FLAKY, STALE])).toEqual({
      connections: [],
      programs: quiet.programs,
    });
    expect((await t.list()).groups).toHaveLength(2);

    // A connection is seen too: this one goes to a port of this machine where nobody listens.
    const { connections } = await outbound(async () => {
      const socket = connect(1, "127.0.0.1");
      await once(socket, "close").catch(() => {});
      socket.destroy();
    });
    expect(connections).toEqual(["net.client.socket"]);
  });
});

describe("GET /api/complaints", () => {
  it("answers what ofs complaints --json prints, and 404 for no such factory", async () => {
    const t = await setup();
    await t.task([FLAKY, STALE]);
    await t.ofs(["complaints", "dismiss", await t.group()]);
    const printed = (await t.ofs(["complaints", "--json"])).out;
    const factory = parseJson(Listed, printed).factory.id;
    const home = new ReadHome({ env: t.env });
    const server = await startAppServer({ home, port: 0, webRoot: PAGE_ROOT });
    try {
      const at = "/api/complaints?factory=";
      const answer = await http(server.port, `${at}${factory}`);
      expect(answer.status).toBe(200);
      expect(JSON.parse(answer.body)).toEqual(JSON.parse(printed));
      expect((await http(server.port, `${at}none`)).status).toBe(404);
    } finally {
      await server.close();
      home.close();
    }
  });
});

describe("ofs complaints dismiss", () => {
  it("puts a group away until a new complaint of it comes in (AC6)", async () => {
    const t = await setup();
    await t.task([FLAKY]);
    const id = await t.group();
    const dismiss = ["complaints", "dismiss", id, "--reason", "known"];
    expect((await t.ofs(dismiss)).out).toContain(`dismissed ${id}`);
    expect(await t.list()).toMatchObject({ groups: [], away: 1 });
    await t.task([STALE]);
    expect((await t.list()).groups.map((group) => group.id)).not.toContain(id);
    expect((await t.ofs(dismiss)).out).toContain("dismissed already");

    await t.task([{ ...FLAKY, what: "test/cart.test.ts fails 2 in 9" }]);
    expect((await t.list()).groups[0]).toMatchObject({
      id,
      reports: 2,
      dismissed: { reason: "known" },
    });
    expect((await t.ofs(["complaints"])).out).toMatch(
      /dismissed before: .*: known/,
    );
  });
});

describe("ofs complaints fix", () => {
  it("starts one task with what was reported, and no second one while it runs (AC5)", async () => {
    // Also where a request needs criteria: the fix brings its own.
    const t = await setup("x-ofs:\n  request:\n    criteria: required\n");
    const criteria = join(t.dir, "criteria.md");
    writeFileSync(criteria, "1. It works.\n");
    const from = await t.run(
      () => ({ complaints: [FLAKY] }),
      "--criteria",
      criteria,
    );
    const id = await t.group();

    const fix = await t.ofs(["complaints", "fix", id]);
    expect(fix.code, fix.err).toBe(0);
    const task = taskIdFrom(fix.out);
    const created = t.events(task).find((e) => e.type === "task.created");
    if (created?.type !== "task.created") throw new Error("no task.created");
    for (const text of [FLAKY.what, FLAKY.how, FLAKY.cost, from, id])
      expect(created.payload.request).toContain(text);
    expect(created.payload.actor?.kind).toBe("person");
    const running = `a fix is running: ${task}`;
    expect((await t.ofs(["complaints"])).out).toContain(running);

    const again = await t.ofs(["complaints", "fix", id]);
    expect(again.code).toBe(0);
    expect(again.out).toContain(running);
    expect(again.out).toContain("no second one was started");
    expect(t.tasks()).toEqual([from, task]);
  });

  it("starts one when two ask at the same time", async () => {
    const t = await setup();
    const from = await t.task([FLAKY]);
    const id = await t.group();
    const runtimes = [0, 1].map(() =>
      openRuntime({ cwd: t.dir, env: t.env, onNotice: () => {} }),
    );
    const fixes = await Promise.all(
      runtimes.map((runtime) => fixComplaints(runtime, id)),
    );
    for (const runtime of runtimes) await runtime.close();
    expect(fixes.filter(({ started }) => started)).toHaveLength(1);
    expect(fixes[0]?.fix.taskId).toBe(fixes[1]?.fix.taskId);
    expect(t.tasks()).toEqual([from, fixes[0]?.fix.taskId]);
  });

  it("says that a fix was cancelled or landed, and may then be asked for again", async () => {
    const t = await setup();
    await t.task([FLAKY]);
    const id = await t.group();
    const fix = async () =>
      taskIdFrom((await t.ofs(["complaints", "fix", id])).out);
    const state = async () => (await t.list()).groups[0]?.fix;
    const first = await fix();
    await t.ofs(["cancel", first]);
    expect(await state()).toMatchObject({ taskId: first, state: "cancelled" });

    const second = await fix();
    expect(second).not.toBe(first);
    t.land(second);
    expect(await state()).toMatchObject({ taskId: second, state: "landed" });
    expect((await t.ofs(["complaints"])).out).toContain(
      `a fix landed: ${second}`,
    );
  });

  it("lets no retry of an earlier fix run beside a newer one", async () => {
    const t = await setup();
    await t.task([FLAKY]);
    const id = await t.group();
    const fix = async () =>
      taskIdFrom((await t.ofs(["complaints", "fix", id])).out);
    const older = await fix();
    await t.ofs(["cancel", older]);
    const newer = await fix();

    const retry = ["retry", older, "--no-run"];
    const before = t.events(older);
    const refused = await t.ofs(retry);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(`another fix of them is running (${newer})`);
    expect(t.events(older)).toEqual(before);

    // Once the newer one has ended the older may go on, and is then the fix that is running.
    await t.ofs(["cancel", newer]);
    expect((await t.ofs(retry)).code).toBe(0);
    const running = `a fix is running: ${older}`;
    expect((await t.ofs(["complaints"])).out).toContain(running);
    const tasks = t.tasks();
    expect((await t.ofs(["complaints", "fix", id])).out).toContain(running);
    expect(t.tasks()).toEqual(tasks);
    // Its landing is what the list says, not the end of the one that was started after it.
    t.land(older);
    const landed = `a fix landed: ${older}`;
    expect((await t.ofs(["complaints"])).out).toContain(landed);
  });

  it("is a person's, as dismiss is: an agent is refused and nothing is written", async () => {
    const t = await setup();
    const from = await t.task([FLAKY]);
    const before = t.events(from);
    const id = await t.group();
    for (const act of ["fix", "dismiss", "take-out"]) {
      const r = await t.ofs(["complaints", act, id], {
        OFS_AGENT_SESSION: "1",
      });
      expect(r.code, act).toBe(2);
      expect(r.err).toContain("refusing to");
    }
    expect(t.tasks()).toEqual([from]);
    expect(t.events(from)).toEqual(before);
  });
});
