/**
 * `ofs retry <task>` of a cancelled task, end to end with a scripted agent and a real git checkout
 * (docs/cli.md, "ofs retry"): it goes on in the stage it was cancelled in, on its own branch and in
 * its own workspace, and one whose change already landed is refused.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  FakeAgent,
  reply,
  scriptTable,
  type FakeReply,
} from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import { cancelTask, retryTask } from "../../src/runtime/human.js";
import { locateTask } from "../../src/runtime/records.js";
import { openRuntime, type DriverFactory } from "../../src/runtime/runtime.js";
import {
  cli,
  gateIdFrom,
  gitIn,
  makeRepo,
  parseJson,
  personEnv,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const Shown = z.looseObject({
  status: z.string(),
  repositories: z.array(
    z.looseObject({ path: z.string(), branch: z.string() }),
  ),
});
const Logged = z.looseObject({ type: z.string(), payload: z.looseObject({}) });

/** A scratch home whose factory drives one repository and runs one step at each end of a task. */
async function scratch(turn?: (request: TurnRequest) => Promise<FakeReply>) {
  const home = temp("stopped-home");
  const dir = writeFactory(temp("stopped"), {
    name: "stopped-factory",
    repositories: [{ owner: "acme-test", name: "stopped" }],
  });
  const file = join(dir, "factory.yaml");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(
      "blueprint:\n  worker: foreman\n",
      `blueprint:\n  worker: foreman\n  x-ofs:\n    finally:\n      - name: mark\n        shell: sh\n        command: echo end\n`,
    ),
  );
  const repo = makeRepo(
    join(temp("stopped-repo"), "stopped"),
    "git@github.com:acme-test/stopped.git",
  );
  const calls: TurnRequest[] = [];
  const rest = scriptTable(sampleRules());
  /** `turn` answers for the stage `implement`; everything else is the sample factory's script. */
  const driverFactory: DriverFactory = ({ sessions }) =>
    new FakeAgent(
      (request) => {
        calls.push(request);
        return turn !== undefined && request.meta.stage === "implement"
          ? turn(request)
          : rest(request);
      },
      { sessions },
    );
  const run = (...args: string[]) =>
    cli(args, { home, cwd: repo, driverFactory });
  const registered = await run(
    "register",
    dir,
    "--checkout",
    `acme-test/stopped=${repo}`,
  );
  expect(registered.code, registered.err).toBe(0);
  const log = async (id: string) =>
    (await run("log", id, "--json")).out
      .trim()
      .split("\n")
      .map((line) => parseJson(Logged, line));
  return {
    home,
    repo,
    run,
    calls,
    /** The results of the step of `x-ofs.finally`, one for each time it ran. */
    ends: async (id: string) =>
      (await log(id))
        .filter((e) => e.type === "finally.ended")
        .map((e) => e.payload["result"]),
    show: async (id: string) => {
      const { status, repositories } = parseJson(
        Shown,
        (await run("show", id, "--json")).out,
      );
      const { path, branch } = present(repositories[0], "the worktree");
      return { status, path, branch };
    },
    log,
  };
}

describe("ofs retry of a cancelled task", () => {
  it("goes on from the stage it was cancelled in, with its branch, workspace and log, to its end", async () => {
    let cancelled = false;
    const s: Awaited<ReturnType<typeof scratch>> = await scratch(
      async (turn) => {
        if (cancelled)
          return reply.done(
            { summary: "went on" },
            { files: { "change.txt": "ready\n" } },
          );
        cancelled = true;
        // Work of the turn that is cut: it is in the worktree when the person cancels.
        appendFileSync(join(turn.cwd, "started.txt"), "half\n");
        const done = await s.run("cancel", turn.taskId, "--reason", "wait");
        expect(done.code, done.err).toBe(0);
        return reply.done({ summary: "too late" });
      },
    );
    const first = await s.run("run", "make a change");
    const id = taskIdFrom(first.out);
    const before = await s.show(id);
    expect(before.status).toBe("cancelled");
    expect(await s.ends(id)).toEqual(["success"]);
    const cut = await s.log(id);

    const retried = await s.run("retry", id, "--note", "go on");
    expect(retried.code, retried.err).toBe(0);
    expect(
      (await s.run("answer", gateIdFrom(retried.out), "approve")).code,
    ).toBe(0);

    expect(await s.show(id)).toEqual({ ...before, status: "completed" });
    expect(gitIn(s.repo, "show", `${before.branch}:started.txt`)).toBe("half");
    const log = await s.log(id);
    expect(log.slice(0, cut.length)).toEqual(cut);
    expect(log.map((e) => e.type)).toContain("task.retried");
    // The same visit and attempt, in the same conversation.
    const turns = s.calls.filter(
      (c) => c.kind === "stage" && c.meta.stage === "implement",
    );
    expect(turns.map((c) => [c.meta.visit, c.meta.attempt])).toEqual([
      [1, 1],
      [1, 1],
    ]);
    expect(new Set(turns.map((c) => c.sessionKey)).size).toBe(1);
    // The steps of x-ofs.finally ran again at the new end.
    expect(await s.ends(id)).toEqual(["success", "success"]);
    expect((await s.run("verify", id)).code).toBe(0);
  });

  it("is not refused after ofs clean: the worktree is made again from its branch, as for a failed task", async () => {
    const s = await scratch();
    const id = taskIdFrom((await s.run("run", "make a change")).out);
    const { branch } = await s.show(id);
    expect((await s.run("cancel", id)).code).toBe(0);
    const cleaned = await s.run("clean", id, "--force");
    expect(cleaned.out).toContain("removed worktree");

    const retried = await s.run("retry", id);
    expect(retried.code, retried.err).toBe(0);
    const answered = await s.run("answer", gateIdFrom(retried.out), "approve");
    expect(answered.code, answered.err).toBe(0);
    expect(await s.show(id)).toMatchObject({ status: "completed", branch });
  });

  it("is refused when its change already landed, with how the log says it did", async () => {
    const s = await scratch();
    const id = taskIdFrom((await s.run("run", "make a change")).out);
    expect((await s.run("cancel", id)).code).toBe(0);
    const refused = async (how: string) => {
      const run = await s.run("retry", id);
      expect(run.code).toBe(2);
      expect(run.err).toContain(
        `task ${id} is cancelled and its change already landed (${how}), so there is nothing to retry`,
      );
    };
    const noted = await s.run("note", id, "merged by hand", "--kind", "merge");
    expect(noted.code, noted.err).toBe(0);
    await refused("a merge of its pull request is recorded");

    const commit = gitIn(s.repo, "rev-parse", "HEAD");
    const resolved = await s.run(
      "resolve",
      id,
      "--note",
      "landed",
      "--commit",
      commit,
    );
    expect(resolved.code, resolved.err).toBe(0);
    await refused(`it is resolved with commit ${commit.slice(0, 12)}`);
    expect((await s.show(id)).status).toBe("cancelled");
    expect((await s.log(id)).map((e) => e.type)).not.toContain("task.retried");
  });

  it("is not taken up by a runner while the cancel still runs the steps of x-ofs.finally", async () => {
    const s = await scratch();
    const id = taskIdFrom((await s.run("run", "make a change")).out);
    const rt = openRuntime({ env: personEnv({ OFS_HOME: s.home }) });
    try {
      const { store } = locateTask(rt, id);
      let holder: string | undefined;
      await cancelTask(rt, id, {
        onFinallyStep: () => {
          retryTask(rt, id);
          holder = store.leaseOwner(id)?.owner;
        },
      });
      // A runner skips a task somebody holds; it is free once the steps are over.
      expect(holder).toBeDefined();
      expect(store.leaseOwner(id)).toBeUndefined();
      expect(store.getTask(id)?.status).toBe("waiting_gate");
    } finally {
      await rt.close();
    }
  });
});
