/**
 * The control room's Automations routes (docs/ui/automations.md): every automation of a factory's
 * files with what fires it, and one automation's polls, answered to a GET from a home opened
 * read-only. What comes from outside names no folder of this machine.
 */
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PollRecord } from "../../src/exec/poll-types.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import type {
  AutomationPollsResponse,
  AutomationsResponse,
} from "../../src/ui/server/api/automations-types.js";
import { homeEnv } from "../mcp/helpers.js";
import { makeRepo, useTemp, writeFactory } from "../runtime/helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();
const NOW = Date.parse("2026-03-04T10:00:00Z");
const KEEP = { keep: { days: 30, polls: 500 } };

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

const SCHEDULE = `triggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\n`;
const FILES = {
  inbox: `---\ndisplayName: Items of the inbox\n${SCHEDULE}x-ofs:\n  poll:\n    run: node list.mjs\n    maxItems: 3\n---\nWork on an item.\nA second line.\n`,
  asleep: `---\nenabled: false\n${SCHEDULE}x-ofs:\n  poll:\n    run: node list.mjs\n---\nSwitched off.\n`,
  nightly: `---\n${SCHEDULE}---\nA schedule and no poll.\n`,
  pushed: `---\ntriggers:\n  - provider: github\n    event: push\n---\nOn a push.\n`,
};

/** A poll of `inbox`, `minute` minutes before now. */
function poll(minute: number, more: Partial<PollRecord> = {}): PollRecord {
  return {
    automation: "inbox",
    at: new Date(NOW - minute * 60_000).toISOString(),
    result: "ok",
    exitCode: 0,
    items: 0,
    new: 0,
    started: [],
    held: [],
    refused: [],
    ...more,
  };
}

/** The factory of the tests with these automations, or the one written already in `made`. */
async function open(files: Record<string, string> = FILES, made?: string) {
  const env = homeEnv(temp("home"));
  const repo = makeRepo(
    join(temp("app"), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  const dir =
    made ??
    writeFactory(temp("factory"), {
      name: "automation-factory",
      repositories: [{ owner: "example", name: "demo-app" }],
    });
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, "automations", name), { recursive: true });
    writeFileSync(join(dir, "automations", name, "automation.md"), text);
  }
  const { factory } = await registerFactory(dir, {
    env,
    checkouts: { "example/demo-app": repo },
  });
  const now = () => NOW;
  const writer = Store.open(
    { name: factory.name, root: factory.path },
    { env, now },
  );
  cleanups.push(() => writer.close());
  const home = new ReadHome({ env, now });
  cleanups.push(() => home.close());
  const server = await startUiServer({
    home,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
    offsetMinutes: () => 0,
  });
  cleanups.push(() => server.close());
  const base = `/api/factory/${factory.id}/automations`;
  return { base, dir, env, factory, port: server.port, writer };
}

describe("GET /api/factory/<id>/automations", () => {
  it("lists every automation of the files with what fires it, and which of them the runner fires by itself", async () => {
    const { base, port, writer } = await open();
    writer.armTrigger("inbox", NOW - 60 * 60_000);
    writer.recordPoll(poll(5, { items: 2 }), KEEP);
    const answer = await json<AutomationsResponse>(port, base);
    expect(answer.polling).toBe(false);
    expect(answer.claimant).toBeUndefined();
    expect(answer.automations.map((a) => [a.name, a.kind, a.fires])).toEqual([
      ["asleep", "poll", false],
      ["inbox", "poll", true],
      ["nightly", "schedule", true],
      ["pushed", "hook", false],
    ]);
    const [asleep, inbox, nightly, pushed] = answer.automations;
    expect(asleep).toMatchObject({ enabled: false, schedule: ["*/5 * * * *"] });
    expect(asleep?.nextDue).toBeUndefined();
    expect(inbox).toMatchObject({
      title: "Items of the inbox",
      about: "Work on an item.",
      file: "automations/inbox/automation.md",
      enabled: true,
      schedule: ["*/5 * * * *"],
      run: "node list.mjs",
      maxItems: 3,
      armedAt: "2026-03-04T09:00:00.000Z",
      lastPoll: { at: "2026-03-04T09:55:00.000Z", result: "ok", items: 2 },
      failedInRow: 0,
    });
    // No `ofs start` runs, so nothing says when it is next due.
    expect(inbox?.nextDue).toBeUndefined();
    expect(nightly).toMatchObject({ schedule: ["*/5 * * * *"], hooks: [] });
    expect(pushed).toMatchObject({ schedule: [], hooks: ["github push"] });
  });

  it("says when a schedule last started its task, who asked for it, and what waits for a runner", async () => {
    const { base, port, writer } = await open();
    const sam = { kind: "person", name: "sam", via: "control-room" } as const;
    const record = poll(5, {
      automation: "nightly",
      ran: "task",
      asked: sam,
      started: [{ key: "2026-03-04T09:55:00.000Z", taskId: "t-one" }],
    });
    writer.recordPoll(record, KEEP);
    writer.automations.ask("nightly", NOW - 1000, sam);
    const one = await json<AutomationPollsResponse>(port, `${base}/nightly`);
    expect(one.automation).toMatchObject({
      fires: true,
      asked: { at: "2026-03-04T09:59:59.000Z", by: sam },
      lastPoll: { at: "2026-03-04T09:55:00.000Z", ran: "task", asked: sam },
    });
    expect(one.automation.run).toBeUndefined();
    expect(one.polls).toHaveLength(1);
  });

  it("names the claimant once a claim was asked for, and reads it without writing", async () => {
    const { base, port, writer } = await open();
    const id = writer.claimantId();
    const answer = await json<AutomationsResponse>(port, base);
    expect(answer.claimant).toMatch(new RegExp(`^[^/]+/${id}$`));
  });

  it("says why the files cannot be read without the factory's folder", async () => {
    const { base, dir, port } = await open();
    // Broken after it was registered: a file the factory's schema refuses.
    writeFileSync(
      join(dir, "automations", "inbox", "automation.md"),
      `---\ntriggers: 7\n---\nNot an automation.\n`,
    );
    const reply = await http(port, base);
    expect(reply.status).toBe(200);
    const answer = await json<AutomationsResponse>(port, base);
    expect(answer.automations).toEqual([]);
    expect(answer.problem).toMatch(/does not validate \(\d+ errors?\)/);
    expect(reply.body).not.toContain(dir);
  });

  it("is a 404 for a factory that is not registered", async () => {
    const { port } = await open();
    expect((await http(port, "/api/factory/nope/automations")).status).toBe(
      404,
    );
  });
});

describe("a loop on the Automations routes", () => {
  it("is named with what it watches, on where its file says so, and on the tasks it started", async () => {
    const loop = (head: string, extra = "") =>
      `---\n${head}${SCHEDULE}x-ofs:\n  loop: self-improvement\n  poll:\n    watch: { problems: check-failed }\n${extra}---\nFix it.\n`;
    const { base, port, factory, env } = await open({
      ...FILES,
      inbox: loop("enabled: true\n", "    maxOpen: 2\n"),
      asleep: loop(""),
    });
    const { automations } = await json<AutomationsResponse>(port, base);
    const [asleep, inbox, nightly] = automations;
    expect(inbox).toMatchObject({
      kind: "poll",
      loop: "self-improvement",
      watch: { problems: "check-failed", min: 3, tasks: 2, days: 14 },
      maxOpen: 2,
      enabled: true,
      fires: true,
    });
    expect(inbox).not.toHaveProperty("run");
    expect(asleep).toMatchObject({ enabled: false, fires: false });
    expect(nightly).not.toHaveProperty("loop");

    const runtime = openRuntime({ env, now: () => NOW });
    const started: string[] = [];
    try {
      const { executor } = await runtime.prepare(factory);
      const trigger = { automation: "inbox", key: "p-1" };
      const looped = { ...trigger, loop: "self-improvement" };
      for (const by of [looped, trigger])
        started.push(executor.createTask("Fix it.", { trigger: by }).id);
    } finally {
      await runtime.close();
    }
    const startedBy = await Promise.all(
      started.map(
        async (id) =>
          (await json<TaskResponse>(port, `/api/task/${id}`)).task.startedBy,
      ),
    );
    expect(startedBy[0]).toMatchObject({
      automation: "inbox",
      loop: "self-improvement",
    });
    expect(startedBy[1]).not.toHaveProperty("loop");
  });
});

describe("the loops of a new factory", () => {
  it("are there and off, propose, and the one on grades needs a validated scorer (AC2, AC8)", async () => {
    const made = join(temp("factory"), "new-factory");
    cpSync(join(process.cwd(), "examples", "sample-factory"), made, {
      recursive: true,
    });
    const { base, port } = await open({}, made);
    const { automations, complaints } = await json<AutomationsResponse>(
      port,
      base,
    );
    const limits = { min: 3, tasks: 2, days: 14 };
    const same = {
      loop: "self-improvement",
      enabled: false,
      fires: false,
      proposes: true,
      maxOpen: 1,
    };
    expect(automations).toMatchObject([
      {
        ...same,
        name: "failed-grades",
        watch: { grades: "quality", ...limits },
        waiting: expect.stringContaining("quality is not validated"),
      },
      {
        ...same,
        name: "repeated-problems",
        watch: { problems: "any", ...limits },
      },
    ]);
    expect(automations[1]).not.toHaveProperty("waiting");
    expect(complaints).toBe(true);
  });
});

describe("GET /api/factory/<id>/automations/<name>", () => {
  it("answers the last polls newest first, bounded by limit, with how many there are and the day's count", async () => {
    const { base, port, writer } = await open();
    // Oldest first: one of two days ago, then five of the last hour, the fourth failed.
    writer.recordPoll(poll(48 * 60), KEEP);
    for (const minute of [25, 20, 15, 10, 5])
      writer.recordPoll(
        poll(
          minute,
          minute === 10
            ? { result: "failed", reason: "exit 3", exitCode: 3 }
            : {},
        ),
        KEEP,
      );
    const answer = await json<AutomationPollsResponse>(
      port,
      `${base}/inbox?limit=2`,
    );
    expect(answer.polls.map((p) => p.at)).toEqual([
      "2026-03-04T09:55:00.000Z",
      "2026-03-04T09:50:00.000Z",
    ]);
    expect(answer).toMatchObject({
      total: 6,
      limit: 2,
      day: { polls: 5, failed: 1 },
      automation: { name: "inbox", fires: true },
    });
    const all = await json<AutomationPollsResponse>(port, `${base}/inbox`);
    expect(all.limit).toBe(20);
    expect(all.polls).toHaveLength(6);
  });

  it("gives an automation that nothing fires with no poll", async () => {
    const { base, port } = await open();
    const answer = await json<AutomationPollsResponse>(port, `${base}/pushed`);
    expect(answer).toMatchObject({
      automation: { kind: "hook", fires: false },
      polls: [],
      total: 0,
      day: { polls: 0, failed: 0 },
    });
  });

  it("refuses a limit that is no whole number from 1 to 200, and an automation that is not there", async () => {
    const { base, port } = await open();
    for (const limit of ["0", "201", "2.5", "all"])
      expect((await http(port, `${base}/inbox?limit=${limit}`)).status).toBe(
        400,
      );
    expect((await http(port, `${base}/inbox?limit=200`)).status).toBe(200);
    expect((await http(port, `${base}/no-such`)).status).toBe(404);
  });

  it("cuts a long reason and output, and names no folder of the factory in them", async () => {
    const { base, dir, port, writer } = await open();
    writer.recordPoll(
      poll(5, {
        result: "failed",
        exitCode: 1,
        reason: `cannot read ${dir}/items.jsonl ${"x".repeat(3000)}`,
        output: `${"y".repeat(9000)}\nError: ENOENT ${dir}/items.jsonl`,
        refused: [{ key: "a", reason: `no room in ${dir}` }],
      }),
      KEEP,
    );
    const reply = await http(port, `${base}/inbox`);
    expect(reply.body).not.toContain(dir);
    const [last] = (await json<AutomationPollsResponse>(port, `${base}/inbox`))
      .polls;
    expect(last?.reason).toHaveLength(1000);
    expect(last?.reason).toMatch(/^cannot read <factory>\/items\.jsonl x+…$/);
    expect(last?.output).toHaveLength(4000);
    expect(last?.output).toMatch(
      /^…y+\nError: ENOENT <factory>\/items\.jsonl$/,
    );
    expect(last?.refused).toEqual([
      { key: "a", reason: "no room in <factory>" },
    ]);
    expect((await http(port, base)).body).not.toContain(dir);
  });

  it("serves the newest kept poll that started a task beside the last poll", async () => {
    const { base, port, writer } = await open();
    const inbox = async () =>
      (await json<AutomationsResponse>(port, base)).automations.find(
        ({ name }) => name === "inbox",
      );
    writer.recordPoll(poll(30), KEEP);
    expect((await inbox())?.lastTask).toBeUndefined();
    writer.recordPoll(
      poll(20, { new: 1, started: [{ key: "a", taskId: "t-a" }] }),
      KEEP,
    );
    writer.recordPoll(
      poll(10, { new: 1, started: [{ key: "b", taskId: "t-b" }] }),
      KEEP,
    );
    writer.recordPoll(poll(5), KEEP);
    const now = await inbox();
    expect(now?.lastPoll?.started).toEqual([]);
    expect(now?.lastTask?.started.map(({ key }) => key)).toEqual(["b"]);
    expect(now?.lastTask?.at).toBe(poll(10).at);
  });

  it("names no path of this machine in what a poll's command printed, wherever the path leads", async () => {
    const { base, port, writer } = await open();
    writer.recordPoll(
      poll(6, {
        result: "failed",
        exitCode: 1,
        reason: "ENOENT: no such file, open '/var/lib/queue/items.jsonl'",
        output: [
          "at list (/opt/tools/list.mjs:12:3)",
          "cache=~/.cache/list C:\\Users\\someone\\list.log",
          "see https://example.test/a/b and source/list.mjs",
          "path:/etc/list.conf",
          "at file:///opt/tools/list.mjs:12:3",
          "3 / 4 done",
        ].join("\n"),
        refused: [{ key: "a", reason: "locked by /run/lock/a.lock" }],
      }),
      KEEP,
    );
    const [last] = (await json<AutomationPollsResponse>(port, `${base}/inbox`))
      .polls;
    expect(last?.reason).toBe("ENOENT: no such file, open '<path>'");
    expect(last?.output).toBe(
      [
        "at list (<path>)",
        "cache=<path> <path>",
        "see https:<path> and source/list.mjs",
        "path:<path>",
        "at file:<path>",
        "3 / 4 done",
      ].join("\n"),
    );
    expect(last?.refused).toEqual([{ key: "a", reason: "locked by <path>" }]);
    const listed = (
      await json<AutomationsResponse>(port, base)
    ).automations.find(({ name }) => name === "inbox");
    expect(listed?.lastPoll?.reason).toBe(last?.reason);
  });
});
