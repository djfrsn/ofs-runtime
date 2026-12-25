/**
 * Eval (a): a factory in one temp directory drives a git repository in another (which holds no
 * factory files). Register, map the checkout, run from inside the checkout (its remote selects the
 * factory), the agent works in a worktree on `ofs/<task>`, the user's checkout is untouched, a gate
 * opens, `inbox` shows it, `answer` continues the task to completion, `log` shows the events.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Store } from "../../src/exec/store.js";
import { readConfig } from "../../src/registry/config.js";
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
  saysOf,
} from "./helpers.js";

const temp = useTemp();

/** The fields of a logged event the test reads. */
const loggedEventSchema = z.looseObject({
  type: z.string(),
  payload: z.looseObject({}),
});

describe("eval (a): one factory driving a repository elsewhere", () => {
  it("registers, runs from the checkout, waits at a gate, answers, completes", async () => {
    const home = temp("home");
    const factoryDir = writeFactory(temp("factory"), {
      name: "widget-factory",
      repositories: [{ owner: "acme-test", name: "widget" }],
    });
    const repo = makeRepo(
      join(temp("repo"), "widget"),
      "git@github.com:acme-test/widget.git",
    );
    const headBefore = gitIn(repo, "rev-parse", "HEAD");
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };

    // Register: valid, but the repository has no checkout yet.
    const registered = await cli(["register", factoryDir], opts);
    expect(registered.err).toBe("");
    expect(registered.code).toBe(0);
    expect(registered.out).toContain(
      "registered widget-factory (widget-factory-",
    );
    expect(registered.out).toContain(
      "repository acme-test/widget: no checkout; map it with: ofs checkout acme-test/widget <dir>",
    );

    // Running before the checkout is mapped: a configuration error that says how to map it.
    const unmapped = await cli(
      ["run", "too early", "--factory", "widget-factory"],
      opts,
    );
    expect(unmapped.code).toBe(2);
    expect(unmapped.err).toContain("ofs checkout acme-test/widget <dir>");

    const mapped = await cli(["checkout", "acme-test/widget", repo], opts);
    expect(mapped.code).toBe(0);
    expect(mapped.out).toBe(`acme-test/widget -> ${repo}\n`);
    expect(readConfig({ OFS_HOME: home }).checkouts).toEqual({
      "acme-test/widget": repo,
    });

    // Run from a subdirectory of the checkout: the git remote selects the factory.
    const run = await cli(["run", "Add a change file"], { ...opts, cwd: repo });
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    const taskId = taskIdFrom(run.out);
    const gateId = gateIdFrom(run.out);
    expect(run.out).toContain("check change-file: passed");
    expect(run.out).toMatch(saysOf(taskId, "waits at a gate"));
    expect(run.out).toContain(
      `gate ${gateId}  widget-factory / task ${taskId} "Add a change file" / stage implement / gate ship`,
    );
    expect(run.out).toContain("question: Ship the change?");
    expect(run.out).toContain("answers: approve, reject");
    expect(run.out).toContain(
      `answer with: ofs answer ${gateId} approve   or   ofs answer ${gateId} reject`,
    );

    // The agent worked in a worktree of the repository on branch ofs/<task>.
    const calls = drivers.calls();
    const cwd = present(calls[0]?.cwd, "the first call's workspace");
    expect(cwd.startsWith(join(home, "factories"))).toBe(true);
    expect(gitIn(cwd, "rev-parse", "--abbrev-ref", "HEAD")).toBe(
      `ofs/${taskId}`,
    );
    expect(
      resolve(
        gitIn(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"),
      ),
    ).toBe(join(repo, ".git"));
    expect(readFileSync(join(cwd, "change.txt"), "utf8")).toBe("ready\n");
    expect(calls.every((c) => c.cwd === cwd)).toBe(true);

    // The user's checkout is untouched: same branch, same commit, clean, no change file.
    expect(gitIn(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
    expect(gitIn(repo, "rev-parse", "HEAD")).toBe(headBefore);
    expect(gitIn(repo, "status", "--porcelain")).toBe("");
    expect(existsSync(join(repo, "change.txt"))).toBe(false);
    expect(gitIn(repo, "branch", "--list", `ofs/${taskId}`)).toContain(
      `ofs/${taskId}`,
    );

    // The inbox shows the gate, labelled.
    const inbox = await cli(["inbox"], opts);
    expect(inbox.code).toBe(0);
    expect(inbox.out).toContain(
      `gate ${gateId}  widget-factory / task ${taskId} "Add a change file" / stage implement / gate ship`,
    );
    const inboxJson = parseJson(
      z.array(
        z.looseObject({
          id: z.string(),
          factory: z.looseObject({ name: z.string() }),
          answers: z.array(z.string()),
        }),
      ),
      (await cli(["inbox", "--json"], opts)).out,
    );
    expect(inboxJson.map((g) => [g.id, g.factory.name, g.answers])).toEqual([
      [gateId, "widget-factory", ["approve", "reject"]],
    ]);

    // A choice outside the allowed answers is a usage error; the gate stays open.
    const wrong = await cli(["answer", gateId, "maybe"], opts);
    expect(wrong.code).toBe(2);
    expect(wrong.err).toContain("accepts only: approve, reject");

    // Answering continues the task here, in the same worktree, to completion.
    const answered = await cli(["answer", gateId, "approve"], {
      ...opts,
      cwd: home,
    });
    expect(answered.err).toBe("");
    expect(answered.code).toBe(0);
    expect(answered.out).toContain(
      `answered gate ship (${gateId}) of task ${taskId} in widget-factory`,
    );
    expect(answered.out).toContain("stage report started");
    expect(answered.out).toMatch(saysOf(taskId, "completed"));
    expect(drivers.calls().every((c) => c.cwd === cwd)).toBe(true);
    expect((await cli(["inbox"], opts)).out).toBe("no open gates\n");

    // The log has the whole story.
    const log = await cli(["log", taskId], opts);
    expect(log.code).toBe(0);
    for (const line of [
      'task created: "Add a change file"',
      // Every turn says when it was asked, before its step ended, and what it runs on.
      "turn stage implement started by implementer",
      "check change-file: passed",
      "gate ship opened",
      'gate ship answered by human via cli: choice "approve"',
      "task completed",
    ]) {
      expect(log.out).toContain(line);
    }
    const jsonl = (await cli(["log", taskId, "--json"], opts)).out
      .trim()
      .split("\n")
      .map((l) => parseJson(z.looseObject({ type: z.string() }), l));
    expect(jsonl[0]?.type).toBe("task.created");
    expect(jsonl.at(-1)?.type).toBe("runner.stopped");

    const show = parseJson(
      z.looseObject({
        status: z.string(),
        outputs: z.looseObject({}),
        workspace: z.string(),
      }),
      (await cli(["show", taskId, "--json"], opts)).out,
    );
    expect(show.status).toBe("completed");
    expect(Object.keys(show.outputs).toSorted()).toEqual([
      "implement",
      "report",
    ]);
    expect(readdirSync(show.workspace)).toContain("widget");

    // Sessions were recorded in the factory's store.
    const entry = readConfig({ OFS_HOME: home }).factories[0];
    const store = Store.open(
      { name: "widget-factory", root: factoryDir },
      { env: { OFS_HOME: home } },
    );
    try {
      expect(store.factoryId).toBe(entry?.id);
      expect(
        store
          .listSessions()
          .map((s) => s.sessionKey)
          .toSorted(),
      ).toEqual([`${taskId}:foreman`, `${taskId}:implementer`]);
    } finally {
      store.close();
    }

    // `ofs list` and `ofs tasks` from inside the checkout.
    const list = await cli(["list"], opts);
    expect(list.out).toContain("widget-factory (");
    expect(list.out).toContain("open gates: 0");
    const tasks = await cli(["tasks"], { ...opts, cwd: repo });
    expect(tasks.out).toMatch(
      new RegExp(`${taskId}  Add a change file  completed`),
    );
  });

  it("resumes in the same worktree with the same base commit", async () => {
    const home = temp("home");
    const factoryDir = writeFactory(temp("factory"), {
      name: "resume-factory",
      repositories: [{ owner: "acme-test", name: "resumable" }],
    });
    const repo = makeRepo(
      join(temp("repo"), "resumable"),
      "https://github.com/acme-test/resumable.git",
    );
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };
    expect(
      (
        await cli(
          ["register", factoryDir, "--checkout", `acme-test/resumable=${repo}`],
          opts,
        )
      ).code,
    ).toBe(0);
    const queued = await cli(["run", "queued only", "--detach"], {
      ...opts,
      cwd: repo,
    });
    expect(queued.code).toBe(0);
    expect(queued.out).toContain("no runner is running");
    const taskId = taskIdFrom(queued.out);
    // A new commit on main after the task was queued: the task still starts from the tip at its first run.
    const run = await cli(["resume", taskId], opts);
    expect(run.code).toBe(0);
    const cwd = present(drivers.calls()[0]?.cwd, "the first call's workspace");
    const base = gitIn(cwd, "merge-base", "HEAD", "main");
    const manifest = parseJson(
      z.looseObject({
        repos: z.array(z.looseObject({ baseCommit: z.string() })),
      }),
      readFileSync(join(cwd, "..", ".ofs-workspace.json"), "utf8"),
    );
    expect(manifest.repos[0]?.baseCommit).toBe(base);
    gitIn(repo, "commit", "-q", "--allow-empty", "-m", "later");
    const gateId = gateIdFrom(run.out);
    expect((await cli(["answer", gateId, "approve"], opts)).code).toBe(0);
    const reused = drivers.calls().at(-1)?.cwd;
    expect(reused).toBe(cwd);
    const events = (await cli(["log", taskId, "--json"], opts)).out
      .trim()
      .split("\n")
      .map((l) => parseJson(loggedEventSchema, l));
    const bases = events
      .filter((e) => e.type === "stage.started")
      .map((e) => e.payload["baseCommit"]);
    expect(new Set(bases).size).toBe(1);
  });

  it("starts at another stage with --stage, and refuses an unknown one as a usage error", async () => {
    const home = temp("home");
    const factory = writeFactory(temp("factory"), {
      name: "stage-factory",
      repositories: [],
    });
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };
    expect((await cli(["register", factory], opts)).code).toBe(0);
    const bad = await cli(
      ["run", "x", "--factory", "stage-factory", "--stage", "nowhere"],
      opts,
    );
    expect(bad.code).toBe(2);
    expect(bad.err).toContain(
      "nowhere is not a stage of stage-factory; stages: implement, report",
    );
    expect(drivers.calls()).toEqual([]);
    const good = await cli(
      ["run", "just report", "--factory", "stage-factory", "--stage", "report"],
      opts,
    );
    expect(good.err).toBe("");
    expect(good.code).toBe(0);
    expect(good.out).toContain("stage report started");
    expect(good.out).not.toContain("stage implement started");
    expect(good.out).toMatch(/task t-[a-z0-9]+ "just report" completed/);
  });
});
