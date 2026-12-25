/**
 * A judge reads the finished work itself (docs/measure.md, "What the judge reads"), end to end: a
 * factory with a review, a gate and a closing report is run and scored through the CLI with fake
 * agents. No model.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import {
  defaultPermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { decideTurnPermission } from "../../src/harness/permissions-turn.js";
import { BESIDE } from "../helpers/beside.js";
import { logOf } from "../review/helpers.js";
import { ANTHROPIC_ONLY, MIXED } from "../review/machines.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  makeRepo,
  parseJson,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import {
  CLAIM,
  finished,
  GREET,
  REMOTE,
  runScore,
  score,
  VERDICT,
  writeScorer,
} from "./judge-setup.js";

const temp = useTemp("file");

/** The folder the copies are made in: beside the store of the one factory. */
function judgeFolder(home: string): string {
  const [id] = readdirSync(join(home, "factories"));
  return join(home, "factories", present(id, "a factory"), "judge");
}

/** The repository as a person sees it: its refs, worktrees, state and index. */
const stateOf = (repo: string) =>
  [
    ["for-each-ref"],
    ["worktree", "list", "--porcelain"],
    ["status", "--porcelain"],
    ["ls-files", "--stage"],
  ].map((args) => gitIn(repo, ...args));

describe("what the judge of a scorer is given", BESIDE, () => {
  it("is the change, the criteria and the files at the task's last commit, and no word of the review, the gate, an earlier score or how it ended", async () => {
    const task = await finished(temp, MIXED);
    let seen = "";
    const { judge, recorded } = await score(task, (turn) => {
      seen = readFileSync(join(turn.cwd, "src/greet.js"), "utf8");
      expect(existsSync(join(turn.cwd, "README.md"))).toBe(true);
      expect(existsSync(join(turn.cwd, ".git"))).toBe(false);
    });
    expect(seen).toBe(GREET);
    expect(judge.prompt).toContain(`+${GREET}`);
    expect(judge.prompt).toContain("CRITERION: greet throws");
    expect(judge.prompt).toContain(CLAIM);
    expect(recorded.payload["code"]).toEqual({
      given: true,
      commits: [expect.stringMatching(/^[0-9a-f]{40}$/)],
    });

    const second = (await score(task)).judge.prompt;
    // The verdicts are in the log, so they are left out and not merely absent.
    // What the judge said is hidden in what `ofs log` prints, so the stored log is read.
    const [id] = readdirSync(join(task.home, "factories"));
    const db = new DatabaseSync(
      join(task.home, "factories", present(id, "a factory"), "state.db"),
      { readOnly: true },
    );
    const log = JSON.stringify(db.prepare("SELECT body FROM events").all());
    db.close();
    expect(JSON.stringify(await logOf(task.home, task.taskId))).not.toContain(
      "JUDGE-REASON",
    );
    for (const verdict of [
      "REVIEW-WORDS",
      "SHIP-QUESTION",
      "REPORT-SHIPPED",
      "JUDGE-REASON",
    ]) {
      expect(log).toContain(verdict);
      expect(second).not.toContain(verdict);
    }
    expect(second).not.toMatch(/approve|shipp|reviewer|completed|\bgate\b/i);
  });

  it("says what was cut from a long change", async () => {
    const long = Array.from({ length: 9000 }, (_, i) => `line ${i}`).join("\n");
    const task = await finished(temp, MIXED, {
      files: { "long.txt": `${long}\n` },
    });
    const { judge } = await score(task, (turn) => {
      expect(readFileSync(join(turn.cwd, "long.txt"), "utf8")).toContain(
        "line 8999",
      );
    });
    expect(judge.prompt).not.toContain("+line 8999");
    expect(judge.prompt).toMatch(/truncated|cut|omitted|left out/i);
  });
});

describe(
  "what the judge of a scorer of the review or the report is given",
  BESIDE,
  () => {
    it.each([
      ["stages", "stages: [review, report]"],
      ["workers", "workers: [reviewer, foreman]"],
    ])(
      "is the change and no word of either, by its %s, and another company's model than the change's judges",
      async (_by, target) => {
        const task = await finished(temp, MIXED, { target });
        const done = await runScore(task, () => VERDICT);
        expect(done.code, done.err).toBe(0);
        expect(done.calls).toHaveLength(2);
        for (const { prompt, worker } of done.calls) {
          expect(prompt).toContain(`+${GREET}`);
          expect(prompt).toContain("CRITERION: greet throws");
          expect(prompt).not.toMatch(
            /REVIEW-WORDS|SHIP-QUESTION|REPORT-SHIPPED/,
          );
          expect(prompt).not.toMatch(/approve|shipp|verdict/i);
          expect(worker.harness.type).toBe("codex");
        }
      },
    );
  },
);

describe(
  "what the judge of a task without a repository is given",
  BESIDE,
  () => {
    it("is what was said before the gate that shipped it, and not the report after it", async () => {
      const home = temp("home");
      const factory = writeFactory(temp("factory"), {
        name: "plain",
        repositories: [],
      });
      writeScorer(factory);
      const { factory: driverFactory } = fakeDrivers(sampleRules());
      const run = (args: string[]) =>
        cli(args, { home, cwd: factory, driverFactory });
      await run(["register", factory]);
      const { out } = await run(["run", "Write it."]);
      const answered = await run(["answer", gateIdFrom(out), "approve"]);
      expect(answered.code, answered.err).toBe(0);
      const taskId = taskIdFrom(out);
      const { judge, recorded } = await score({ home, repo: factory, taskId });
      expect(judge.prompt).toContain("wrote change.txt");
      expect(judge.prompt).not.toMatch(/approve|shipp|Ship the change/i);
      expect(recorded.payload["code"]).toEqual({
        given: false,
        reason: "the task has no repository",
      });
    });
  },
);

describe(
  "what the judge of a task with two repositories is given",
  BESIDE,
  () => {
    it("is both changes and both repositories side by side, and nothing said after the gate of the stage that made them", async () => {
      const home = temp("home");
      const names = ["one", "two"];
      const factory = writeFactory(temp("factory"), {
        name: "pair",
        repositories: names.map((name) => ({ owner: "example-test", name })),
      });
      writeScorer(factory);
      const repos = names.map((name) =>
        makeRepo(
          join(temp(name), name),
          `git@github.com:example-test/${name}.git`,
        ),
      );
      const files = {
        "change.txt": "x\n",
        "one/a.txt": "FIRST\n",
        "two/b.txt": "SECOND\n",
      };
      const drivers = fakeDrivers(
        sampleRules([
          {
            kind: "stage",
            stage: "implement",
            reply: reply.done({ summary: CLAIM }, { files }),
          },
          {
            kind: "stage",
            stage: "report",
            reply: reply.done({ report: "REPORT-SHIPPED" }),
          },
        ]),
      );
      const run = (args: string[]) =>
        cli(args, { home, cwd: factory, driverFactory: drivers.factory });
      const registered = await run([
        "register",
        factory,
        ...repos.flatMap((repo, i) => [
          "--checkout",
          `example-test/${names[i]}=${repo}`,
        ]),
      ]);
      expect(registered.code, registered.err).toBe(0);
      const { out } = await run(["run", "Change both."]);
      const answered = await run(["answer", gateIdFrom(out), "approve"]);
      expect(answered.code, answered.err).toBe(0);
      const taskId = taskIdFrom(out);
      const { judge, recorded } = await score(
        { home, repo: factory, taskId },
        (turn) => {
          expect(readFileSync(join(turn.cwd, "one/a.txt"), "utf8")).toBe(
            "FIRST\n",
          );
          expect(readFileSync(join(turn.cwd, "two/b.txt"), "utf8")).toBe(
            "SECOND\n",
          );
        },
      );
      expect(judge.prompt).toContain("+FIRST");
      expect(judge.prompt).toContain("+SECOND");
      expect(judge.prompt).toContain(CLAIM);
      expect(judge.prompt).not.toMatch(/approve|shipp|Ship the change/i);
      expect(recorded.payload["code"]).toMatchObject({
        given: true,
        commits: [expect.any(String), expect.any(String)],
      });
    });
  },
);

describe("the copy a judge works in", BESIDE, () => {
  it("can be read and not changed, lets nothing else be reached, and is gone afterwards with the repository as before", async () => {
    const task = await finished(temp, MIXED);
    const before = stateOf(task.repo);
    const outside = join(temp("outside"), "secret.txt");
    writeFileSync(outside, "s");
    let cwd = "";
    await score(task, (turn) => {
      cwd = turn.cwd;
      symlinkSync(outside, join(cwd, "link.txt"));
      const policy = defaultPermissionPolicy({ OFS_HOME: task.home });
      const asked = (kind: string, path: string, command?: string) => {
        const query: PermissionQuery = {
          kind,
          title: kind,
          paths: [path],
          workspace: cwd,
        };
        if (command !== undefined) query.command = command;
        return decideTurnPermission(policy, query, turn).action;
      };
      const file = join(cwd, "src/greet.js");
      expect(asked("read", file)).toBe("allow");
      expect(asked("search", cwd)).toBe("allow");
      expect(asked("edit", file)).toBe("deny");
      expect(asked("delete", file)).toBe("deny");
      expect(asked("execute", file, "touch src/greet.js")).toBe("deny");
      expect(asked("read", outside)).toBe("deny");
      expect(asked("read", join(cwd, "link.txt"))).toBe("deny");
      expect(asked("read", join(task.repo, "README.md"))).toBe("deny");
      // Whatever got past this would write to the copy alone.
      writeFileSync(file, "changed");
    });
    expect(cwd.startsWith(judgeFolder(task.home))).toBe(true);
    expect(readdirSync(judgeFolder(task.home))).toEqual([]);
    expect(stateOf(task.repo)).toEqual(before);
  });

  it("is removed when the judge fails, and one a killed scoring left is removed by the next", async () => {
    const task = await finished(temp, MIXED);
    const folder = judgeFolder(task.home);
    const { pid } = spawnSync(process.execPath, ["--version"]);
    mkdirSync(join(folder, `code-${pid}-left`, "code"), { recursive: true });
    // One of a scoring that still runs (this process) stays.
    mkdirSync(join(folder, `code-${process.pid}-busy`));
    const failed = await runScore(task, () => {
      throw new Error("no more credit");
    });
    expect(failed.code).not.toBe(0);
    expect(readdirSync(folder)).toEqual([`code-${process.pid}-busy`]);
  });
});

describe("a task whose worktree or commits are gone", BESIDE, () => {
  it("is scored with the code from the checkout, and without it once the commits are gone, which the score says", async () => {
    const task = await finished(temp, MIXED);
    const cleaned = await cli(["clean", "--finished"], { home: task.home });
    expect(cleaned.code, cleaned.err).toBe(0);
    const kept = await score(task);
    expect(kept.recorded.payload["code"]).toMatchObject({ given: true });
    expect(kept.out).not.toContain("not read");

    // The repository cloned anew: the task's commits were never pushed.
    renameSync(task.repo, `${task.repo}-old`);
    makeRepo(task.repo, REMOTE);
    const gone = await score(task);
    const reason = "the task's commits are no longer in its repository";
    expect(gone.recorded.payload["code"]).toEqual({ given: false, reason });
    expect(gone.out).toContain(`the code was not read: ${reason}`);
    expect(gone.judge.prompt).toContain(
      "The change and the code cannot be read here",
    );
    expect(gone.judge.prompt).toContain(CLAIM);
  });
});

describe("which model judges", BESIDE, () => {
  it("is another company's than the one that did the work, and the score and the command say so", async () => {
    const task = await finished(temp, MIXED);
    const { judge, recorded, out } = await score(task);
    expect(judge.worker.harness).toMatchObject({
      type: "codex",
      model: "gpt-6.1-sol",
    });
    expect(recorded).toMatchObject({
      adapter: "codex",
      model: "gpt-6.1-sol",
      payload: { independence: "different-family" },
    });
    expect(out).toContain(
      "judge: codex/gpt-6.1-sol, another company's model than the one that did the work",
    );
    // A second asking judges nothing, and still says who judged.
    const again = await cli(["score", task.taskId, "--json"], {
      home: task.home,
      cwd: task.repo,
      driverFactory: fakeDrivers([]).factory,
    });
    expect(parseJson(z.json(), again.out)).toMatchObject([
      {
        status: "already-scored",
        judge: { adapter: "codex", independence: "different-family" },
        code: { given: true },
      },
    ]);
  });

  it("is the same model on a machine with one sign-in and one model", async () => {
    const only = { adapter: "claude-code", model: "opus" };
    const task = await finished(temp, {
      foreman: only,
      worker: only,
      reviewer: only,
    });
    const { recorded, out } = await score(task);
    expect(recorded).toMatchObject({
      ...only,
      payload: { independence: "same-model-new-session" },
    });
    expect(out).toContain(
      "judge: claude-code/opus, the same model that did the work",
    );
  });

  it("is the one the scorer names", async () => {
    const task = await finished(temp, ANTHROPIC_ONLY, {
      model: "judge-model-x",
    });
    const { judge } = await score(task);
    expect(judge.worker.harness.model).toBe("judge-model-x");
  });
});
