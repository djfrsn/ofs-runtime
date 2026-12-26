// @module-tag protection
/**
 * The two answers to a near match (docs/cli.md, "A near match"; 918): what each records,
 * who may give one, and what the API and the numbers say before and after.
 */
import { describe, expect, it } from "vitest";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  NumbersResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import type { InboxHistoryResponse } from "../../src/ui/server/api/inbox-history-types.js";
import { json, PAGE_ROOT, startUiServer } from "../ui/helpers.js";
import {
  commit,
  expectUnresolved,
  type Failed,
  resolutions,
} from "./found-work-kit.js";
import { cli, gitIn } from "./helpers.js";
import { FILE, nearMatches, text, waiting } from "./near-match-kit.js";

describe("the answer to a near match", () => {
  it("yes resolves the task with the commit, and says a person confirmed it", async () => {
    const { s, at } = await waiting();
    const note = ["--note", "one line was wrong"];
    const yes = ["resolve", s.taskId, "--confirm", at.slice(0, 12)];
    const done = await s.ofs([...yes, ...note]);
    expect(done.code, done.err).toBe(0);
    expect(done.out).toContain("is failed and marked resolved");
    expect(await resolutions(s)).toMatchObject([
      {
        note: "near match confirmed by a person: the commit holds 41 of the 42 lines the task changed; one line was wrong",
        commit: at,
        repo: "acme-test/app",
        by: "human",
        channel: "cli",
        actor: { kind: "person" },
      },
    ]);
    expect((await s.ofs(["show", s.taskId])).out).not.toContain("near match: ");
    // A second answer finds nothing that waits, and records nothing.
    for (const flag of ["--confirm", "--refuse"]) {
      const again = await s.ofs(["resolve", s.taskId, flag, at]);
      expect(again.code).toBe(2);
      expect(again.err).toContain("no near match waits for an answer");
    }
    await s.start();
    expect(await resolutions(s)).toHaveLength(1);
    expect(await nearMatches(s)).toHaveLength(1);
    expect((await s.ofs(["verify", s.taskId])).code).toBe(0);
  });

  it("no leaves the task failed, and only a better commit is offered after it, also by a new runner", async () => {
    const { s, at } = await waiting();
    const done = await s.ofs(["resolve", s.taskId, "--refuse", at]);
    expect(done.code, done.err).toBe(0);
    expect(done.out).toContain(
      `is failed: commit ${at} is recorded as not its work`,
    );
    const events = await nearMatches(s);
    expect(events[1]).toMatchObject({
      kind: "refused",
      commit: at,
      repo: "acme-test/app",
      by: "human",
      actor: { kind: "person" },
    });
    await expectUnresolved(s);
    expect((await s.ofs(["log", s.taskId])).out).toContain(
      `near match refused by human via cli: commit ${at.slice(0, 12)} in acme-test/app is not the task's work`,
    );

    await s.start();
    commit(s.checkout, { "later.txt": "later\n" });
    await s.start();
    expect(await nearMatches(s)).toHaveLength(2);

    // Every line, beside one more, so that the branch does not merge there without a conflict.
    gitIn(s.checkout, "rm", "-q", FILE);
    gitIn(s.checkout, "commit", "-q", "-m", "away");
    const better = commit(s.checkout, { [FILE]: `${text(42)}more\n` });
    await s.start();
    expect((await nearMatches(s)).slice(2)).toMatchObject([
      { kind: "found", commit: better, matching: 42 },
    ]);
    await expectUnresolved(s);
  });

  it("that was no still holds after a retry, which ends one that waits", async () => {
    const { s, at } = await waiting();
    const retry = () => s.ofs(["retry", s.taskId]);
    // The agent fails it again without other work: the same commit is offered for the new end.
    expect((await retry()).code).toBe(1);
    expect((await s.ofs(["show", s.taskId])).out).not.toContain("near match: ");
    await s.start();
    expect(await nearMatches(s)).toMatchObject([
      { commit: at },
      { commit: at },
    ]);
    expect((await s.ofs(["resolve", s.taskId, "--refuse", at])).code).toBe(0);
    expect((await retry()).code).toBe(1);
    await s.start();
    expect(await nearMatches(s)).toHaveLength(3);
  });
});

describe("who may answer a near match", () => {
  it("is a person's or a declared delegate's, as ofs resolve is", async () => {
    const answers = ["--refuse", "--confirm"];
    const { s, at } = await waiting();
    const agent = (...args: string[]) =>
      cli(["resolve", s.taskId, ...args], {
        home: String(s.env["OFS_HOME"]),
        cwd: s.checkout,
        env: { CLAUDECODE: "1" },
        interactive: false,
      });
    const refusals = async (...as: string[]) => {
      for (const flag of answers) {
        const refused = await agent(flag, at, ...as);
        expect(refused.code).toBe(2);
        expect(refused.err).toContain("resolve a task");
      }
      expect(await nearMatches(s)).toHaveLength(1);
      await expectUnresolved(s);
    };
    await refusals();
    const factory = "found-factory";
    const declare = (command: "retry" | "resolve") =>
      updateConfig(s.env, (config) => {
        config.actor = { name: "alex" };
        config.delegates = {
          night: { commands: [{ factory, commands: [command] }] },
        };
      });
    declare("retry");
    await refusals("--as", "night");
    declare("resolve");

    const byNight = {
      by: "delegate",
      delegate: "night",
      for: "alex",
      rule: { factory, commands: ["resolve"] },
      actor: { kind: "delegate", name: "night" },
    };
    const no = await agent("--refuse", at, "--as", "night");
    expect(no.code, no.err).toBe(0);
    expect((await nearMatches(s))[1]).toMatchObject({
      ...byNight,
      kind: "refused",
    });

    const other = await waiting();
    updateConfig(other.s.env, (config) => {
      const { actor, delegates } = readConfig(s.env);
      Object.assign(config, { actor, delegates });
    });
    const yes = await cli(
      ["resolve", other.s.taskId, "--confirm", other.at, "--as", "night"],
      {
        home: String(other.s.env["OFS_HOME"]),
        env: { CLAUDECODE: "1" },
        interactive: false,
      },
    );
    expect(yes.code, yes.err).toBe(0);
    expect(await resolutions(other.s)).toMatchObject([
      {
        ...byNight,
        note: "near match confirmed by a delegate: the commit holds 41 of the 42 lines the task changed",
      },
    ]);
  });
});

describe("the options of ofs resolve", () => {
  it("take one answer, for the commit that waits", async () => {
    const { s, at } = await waiting();
    const wrong: [string[], string][] = [
      [["--confirm", at, "--refuse", at], "not both"],
      [["--confirm", at, "--commit", at], "--commit does not go with"],
      [["--confirm", "main"], `that is ${at}`],
      [["--refuse", "0000000"], `that is ${at}`],
    ];
    for (const [args, why] of wrong) {
      const refused = await s.ofs(["resolve", s.taskId, ...args]);
      expect(refused.code).toBe(2);
      expect(refused.err).toContain(why);
    }
    expect(await nearMatches(s)).toHaveLength(1);
    await expectUnresolved(s);
  });
});

/** What the control room's server says of the task's home. */
async function served(s: Failed) {
  const home = new ReadHome({ env: s.env });
  const server = await startUiServer({ home, port: 0, webRoot: PAGE_ROOT });
  try {
    const { port } = server;
    return {
      detail: await json<TaskResponse>(port, `/api/task/${s.taskId}`),
      inbox: await json<InboxHistoryResponse>(port, "/api/inbox"),
      numbers: await json<NumbersResponse>(port, "/api/numbers?range=all"),
    };
  } finally {
    await server.close();
    home.close();
  }
}

/** The numbers an answer may not change. */
const counts = ({
  numbers: { tasks, total },
}: Awaited<ReturnType<typeof served>>) => ({
  tasks,
  failed: total.failed,
  completed: total.completed,
  clean: total.clean,
});

describe("the API", () => {
  it("carries the near match in the task's detail and in the list of what waits, without a path of this machine", async () => {
    const { s, at } = await waiting();
    const before = await served(s);
    const match = {
      repo: "acme-test/app",
      commit: at,
      matching: 41,
      total: 42,
      files: [{ path: FILE, onlyTask: ["+line 7"] }],
    };
    expect(before.detail.task.nearMatch).toMatchObject(match);
    expect(before.inbox.nearMatches).toMatchObject([
      { taskId: s.taskId, status: "failed", nearMatch: match },
    ]);
    const sent = JSON.stringify([
      before.detail.task.nearMatch,
      before.inbox.nearMatches,
    ]);
    for (const folder of [s.checkout, s.worktree, String(s.env["OFS_HOME"])])
      expect(sent).not.toContain(folder);

    expect((await s.ofs(["resolve", s.taskId, "--confirm", at])).code).toBe(0);
    const after = await served(s);
    expect(after.detail.task).not.toHaveProperty("nearMatch");
    expect(after.inbox).not.toHaveProperty("nearMatches");
  });

  it.each(["--confirm", "--refuse"])(
    "counts the task as failed, and not as done autonomously, before and after %s",
    async (flag) => {
      const { s, at } = await waiting();
      const before = await served(s);
      expect((await s.ofs(["resolve", s.taskId, flag, at])).code).toBe(0);
      const after = await served(s);
      expect(counts(before)).toEqual({
        tasks: 1,
        failed: { value: 1, tasks: [s.taskId] },
        completed: { value: 0, tasks: [] },
        clean: { share: { value: 0, tasks: [] }, of: 1 },
      });
      expect(counts(after)).toEqual(counts(before));
      expect(after.detail.task.status).toBe("failed");
    },
  );
});
