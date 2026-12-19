/** `ofs clean`: removes the worktrees of finished tasks only; branches, state and log stay. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
  writeFactory,
  parseJson,
  present,
} from "./helpers.js";

const temp = useTemp();

async function setup(factoryExtra = "") {
  const home = temp("home");
  const factory = writeFactory(temp("factory"), {
    name: "clean-factory",
    repositories: [{ owner: "acme-test", name: "tidy" }],
    factoryExtra,
  });
  const repo = makeRepo(
    join(temp("repo"), "tidy"),
    "git@github.com:acme-test/tidy.git",
  );
  const opts = { home, driverFactory: fakeDrivers().factory };
  expect(
    (
      await cli(
        ["register", factory, "--checkout", `acme-test/tidy=${repo}`],
        opts,
      )
    ).code,
  ).toBe(0);
  return { home, repo, opts };
}

/** The fields of `ofs show --json` the test reads. */
const shownSchema = z.looseObject({
  status: z.string(),
  repositories: z.array(
    z.looseObject({
      path: z.string(),
      present: z.boolean(),
      branch: z.string(),
      headCommit: z.string().optional(),
    }),
  ),
});

describe("ofs clean", () => {
  it("removes finished tasks’ worktrees and never touches a waiting task", async () => {
    const { home, repo, opts } = await setup();
    // A task that completes (started at `report`) and one that waits at the gate.
    const done = taskIdFrom(
      (
        await cli(["run", "finished", "--stage", "report"], {
          ...opts,
          cwd: repo,
        })
      ).out,
    );
    const waitingRun = await cli(["run", "waiting"], { ...opts, cwd: repo });
    const waiting = taskIdFrom(waitingRun.out);
    const show = async (id: string) =>
      parseJson(shownSchema, (await cli(["show", id, "--json"], { home })).out);
    const doneTree = present(
      (await show(done)).repositories[0]?.path,
      "the finished task's worktree",
    );
    const waitingTree = present(
      (await show(waiting)).repositories[0]?.path,
      "the waiting task's worktree",
    );

    const refused = await cli(["clean", waiting], { home });
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      `task ${waiting} is waiting_gate; only completed, failed and cancelled tasks are cleaned`,
    );
    expect((await cli(["clean"], { home })).code).toBe(2);

    const cleaned = await cli(["clean", "--finished"], { home });
    expect(cleaned.err).toBe("");
    expect(cleaned.code).toBe(0);
    expect(cleaned.out).toContain(`task ${done} in clean-factory (completed)`);
    expect(cleaned.out).toContain(
      `acme-test/tidy: removed worktree ${doneTree}; branch ofs/${done} kept`,
    );
    expect(cleaned.out).not.toContain(waiting);
    expect(existsSync(doneTree)).toBe(false);
    expect(existsSync(waitingTree)).toBe(true);
    expect(gitIn(repo, "branch", "--list", `ofs/${done}`)).toContain(
      `ofs/${done}`,
    );
    expect(gitIn(repo, "worktree", "list")).not.toContain(doneTree);

    // State and log stay; show says the worktree is gone and still points at the branch.
    const after = await show(done);
    expect(after.status).toBe("completed");
    expect(after.repositories[0]).toMatchObject({
      present: false,
      branch: `ofs/${done}`,
      headCommit: gitIn(repo, "rev-parse", `ofs/${done}`),
    });
    expect((await cli(["show", done], { home })).out).toContain(
      "(removed; the branch is kept)",
    );
    expect((await cli(["log", done], { home })).out).toContain(
      "task completed",
    );
    expect((await cli(["clean", "--finished"], { home })).out).toBe(
      "nothing to clean\n",
    );

    // After cancel: the output says the worktree is kept until clean.
    const cancelled = await cli(["cancel", waiting], { home });
    expect(cancelled.out).toContain(
      `its worktree is kept until you run: ofs clean ${waiting} (the branch stays after that too)`,
    );
    expect((await cli(["clean", waiting], { home })).out).toContain(
      `removed worktree ${waitingTree}`,
    );
    expect(gateIdFrom(waitingRun.out)).toMatch(/^g-/);
  });

  it("keeps a worktree with uncommitted changes unless --force", async () => {
    const { home, repo, opts } = await setup(
      'x-ofs:\n  defaults:\n    commit: "off"\n',
    );
    const run = await cli(["run", "dirty"], { ...opts, cwd: repo });
    const taskId = taskIdFrom(run.out);
    expect((await cli(["cancel", taskId], { home })).code).toBe(0);
    const kept = await cli(["clean", taskId], { home });
    expect(kept.code).toBe(0);
    expect(kept.out).toContain(
      "it has uncommitted changes (use --force to remove it anyway)",
    );
    const forced = await cli(["clean", taskId, "--force"], { home });
    expect(forced.out).toContain("removed worktree");
    expect(gitIn(repo, "status", "--porcelain")).toBe("");
  });
});
