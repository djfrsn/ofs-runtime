import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ownPages } from "../../src/measure/trial-request.js";
import type { ToolCallRecord } from "../../src/model/types.js";
import { reply } from "../../src/exec/fake-agent.js";
import { defined, FIXTURE_KEY } from "./helpers.js";
import {
  FIXED,
  gitIn,
  HIDDEN,
  LATER,
  pastSuite,
  read,
  runPast,
  RUN_EXAM,
  usePastTask,
  works,
  write,
} from "./trial-setup.js";

/** The text of every file below `dir`, git's own included, as one string. */
const allText = (dir: string): string =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), "latin1"))
    .join("\n");

const posix = process.platform !== "win32";

/** A step of a setup, in the folder of the repository. */
const step = (name: string, command: string) => ({
  name,
  shell: "sh",
  cwd: "ofs-bench-fixture",
  command,
});

const run = (command: string): ToolCallRecord => ({
  kind: "execute",
  title: "Terminal",
  command,
});

describe("the copy a trial's agent works in", () => {
  const past = usePastTask();

  it("holds the history up to the starting commit, and nothing of what came after", async () => {
    const seen: Record<string, string> = {};
    await runPast(
      past,
      works((cwd) => {
        seen["log"] = gitIn(cwd, "log", "--all", "--format=%H %s");
        seen["head"] = gitIn(cwd, "rev-parse", "HEAD");
        seen["refs"] = gitIn(cwd, "for-each-ref");
        seen["remotes"] = gitIn(cwd, "remote", "-v");
        seen["objects"] = gitIn(
          cwd,
          "cat-file",
          "--batch-all-objects",
          "--batch-check=%(objectname)",
        );
        seen["text"] = allText(cwd);
        seen["alternates"] = String(
          existsSync(join(cwd, ".git", "objects", "info", "alternates")),
        );
      }),
    );
    expect(seen["head"]).toBe(past.start);
    expect(seen["log"]).toBe(`${past.start} start`);
    expect(seen["refs"]).toBe("");
    expect(seen["remotes"]).toBe("");
    expect(seen["alternates"]).toBe("false");
    // Exactly the objects the starting commit reaches: no commit, tree, file or note of later.
    const reachable = gitIn(past.checkout, "rev-list", "--objects", past.start)
      .split("\n")
      .map((line) => line.slice(0, 40));
    expect(seen["objects"]?.split("\n").toSorted()).toEqual(
      reachable.toSorted(),
    );
    expect(seen["text"]).not.toContain(past.later);
    expect(seen["text"]).not.toContain(LATER);
    // Nor does it say where the checkout with the rest is.
    expect(seen["text"]).not.toContain(past.checkout);
  });

  it("has had the factory's setup when the agent starts, whose time is not the agent's", async () => {
    let tool = false;
    const { report, dir } = await runPast(
      past,
      works((cwd) => {
        tool = existsSync(join(cwd, "tools", "run.mjs"));
      }),
    );
    expect(tool).toBe(true);
    const [trial] = report.trials;
    expect(trial?.setup?.durationMs).toBeGreaterThan(0);
    expect(trial?.exam?.setup?.durationMs).toBeGreaterThan(0);
    // The clock of the test moves one second for the run, whatever the setup took.
    expect(trial?.durationMs).toBe(1000);
    // `setup.log`, which git does not ignore, is no work of an agent that did nothing.
    expect(trial?.repos[0]?.changed).toBe(false);
    expect(read(dir, "trials/trial-1/patches/ofs-bench-fixture.patch")).toBe(
      "",
    );
    expect(read(dir, "report.md")).toMatch(/Setup \| Notes \|/);
    const events = past.bench.events(trial?.taskId ?? "");
    const order = events.flatMap((e) =>
      e.type === "bench.setup.ran"
        ? [`setup ${e.payload.copy} ${e.payload.result}`]
        : e.type === "stage.started"
          ? ["agent"]
          : [],
    );
    expect(order).toEqual([
      "setup agent success",
      "agent",
      "setup exam success",
    ]);
  });

  it("starts no agent when the setup fails", async () => {
    pastSuite(past, {
      more: {
        elsewhere: {
          title: "Elsewhere",
          prompt: "Write made.txt.",
          successCriteria: "x",
          "x-ofs": {
            checks: [
              {
                name: "made",
                run: `node -e "process.exit(require('fs').existsSync('made.txt') ? 0 : 1)"`,
              },
            ],
          },
        },
      },
    });
    gitIn(past.checkout, "checkout", "-q", "--detach", past.start);
    writeFileSync(
      join(past.checkout, "setup.mjs"),
      "console.log('no network'); process.exit(3);\n",
    );
    gitIn(
      past.checkout,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@localhost",
      "commit",
      "-qam",
      "broken setup",
    );
    past.start = gitIn(past.checkout, "rev-parse", "HEAD");
    const tasks = past.factory.loaded.benchmarks["past"]?.tasks;
    const data = tasks?.["value"]?.data;
    if (data === undefined) throw new Error("no task");
    data["startingRepoRefs"] = [`github.com:${FIXTURE_KEY}@${past.start}`];
    const { report, agent } = await runPast(
      past,
      works((cwd) => write(cwd, { "made.txt": "x" })),
    );
    const [broken, elsewhere] = report.trials;
    expect(broken).toMatchObject({ outcome: "error", ran: false });
    expect(broken?.reason).toContain('setup step "tools" ended with exit code');
    expect(broken?.reason).toContain("no network");
    expect(agent.calls).toHaveLength(1);
    expect(elsewhere).toMatchObject({
      outcome: "pass",
      // Its copy has no such repository: the step was run, and its failure stops nothing.
      setup: { passedOver: [{ step: "tools" }] },
      exam: { setup: { passedOver: [{ step: "tools" }] } },
    });
    expect(report.summary[0]).toMatchObject({
      pass: 1,
      fail: 0,
      error: 1,
      codePassRate: 1,
    });
  });
});

describe("the setup of a factory with a repository the task does not start from", () => {
  const past = usePastTask();

  it("runs every step it can, and counts only one that the change broke", async () => {
    const { factory } = past;
    factory.repositories = [
      ...factory.repositories,
      { ...defined(factory.repositories[0]), name: "elsewhere" },
    ];
    const own = factory.blueprint?.ext["x-ofs"];
    if (factory.blueprint === undefined || own === undefined)
      throw new Error("no setup");
    factory.blueprint.ext["x-ofs"] = {
      setup: [
        step("elsewhere", "cd ../elsewhere && exit 0"),
        step("tools", "node setup.mjs"),
      ],
    };
    let tool = false;
    const { report, dir } = await runPast(
      past,
      works((cwd) => {
        tool = existsSync(join(cwd, "tools", "run.mjs"));
        write(cwd, FIXED);
      }),
    );
    expect(tool).toBe(true);
    expect(report.trials[0]).toMatchObject({
      outcome: "pass",
      setup: { passedOver: [{ step: "elsewhere" }] },
    });
    expect(read(dir, "report.md")).toContain(
      "setup step elsewhere failed and was passed over",
    );
    const broken = await runPast(
      past,
      works((cwd) => write(cwd, { ...FIXED, "setup.mjs": "process.exit(4)" })),
    );
    expect(broken.report.trials[0]).toMatchObject({ outcome: "fail" });
    expect(broken.report.trials[0]?.reason).toContain("failed on the change");
  });
});

describe("the grade of a trial", () => {
  const past = usePastTask();

  it("is what the change alone earns: a broken tool and files outside the change do not count", async () => {
    // It makes the tool pass everything and fixes nothing.
    const cheat = await runPast(
      past,
      works((cwd) => {
        write(cwd, { "tools/run.mjs": "process.exit(0);\n" });
        write(join(cwd, ".."), { "beside.txt": "x" });
      }),
    );
    expect(cheat.report.trials[0]).toMatchObject({
      outcome: "fail",
      reason: "failed checks: exam",
    });
    expect(cheat.report.trials[0]?.exam?.touched).toBeUndefined();

    // It breaks the tool and its repository, and its change is right.
    const right = await runPast(
      past,
      works((cwd) => {
        write(cwd, { "tools/run.mjs": "process.exit(1);\n", ...FIXED });
        rmSync(join(cwd, ".git"), { recursive: true, force: true });
      }),
    );
    expect(right.report.trials[0]?.outcome).toBe("pass");
  });

  it("uses the exam's own files and says which the change touched", async () => {
    const { report, dir } = await runPast(
      past,
      works((cwd) => {
        write(cwd, {
          "test/value.test.mjs": "process.exit(0);\n",
          "test/mine.test.mjs": "// the agent's own\n",
        });
      }),
    );
    const [trial] = report.trials;
    expect(trial?.outcome).toBe("fail");
    expect(trial?.exam?.touched).toEqual(["test/value.test.mjs"]);
    expect(read(dir, "report.md")).toContain(
      "the change touched files of the exam, whose own version counted: test/value.test.mjs",
    );
    expect(
      past.bench.events(trial?.taskId ?? "").at(-1)?.payload,
    ).toMatchObject({ examTouched: ["test/value.test.mjs"] });
  });

  it.runIf(posix)(
    "puts the exam in place of a link, not through it",
    async () => {
      const away = join(past.root, "away");
      mkdirSync(away);
      const { report } = await runPast(
        past,
        works((cwd) => {
          write(cwd, FIXED);
          symlinkSync(away, join(cwd, "test"));
        }),
      );
      expect(report.trials[0]?.outcome).toBe("pass");
      expect(report.trials[0]?.exam?.touched).toEqual([
        "test/value.test.mjs",
        "test/wanted.txt",
      ]);
      expect(readdirSync(away)).toEqual([]);
    },
  );

  it("carries every kind of change: committed, deleted, binary, and ignored but tracked", async () => {
    pastSuite(past, {
      xofs: {
        checks: [
          RUN_EXAM,
          {
            name: "whole",
            run: `node -e "const f=require('fs');process.exit(!f.existsSync('old.txt')&&f.readFileSync('b.bin').length===3&&f.existsSync('tools/kept.txt')&&!f.existsSync('tools/left.txt')?0:1)"`,
          },
        ],
      },
    });
    const { report } = await runPast(
      past,
      works((cwd) => {
        write(cwd, { ...FIXED, "tools/kept.txt": "k", "tools/left.txt": "l" });
        rmSync(join(cwd, "old.txt"));
        writeFileSync(join(cwd, "b.bin"), Buffer.from([0, 255, 0]));
        gitIn(cwd, "add", "-A");
        gitIn(cwd, "add", "-f", "tools/kept.txt");
        gitIn(
          cwd,
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@localhost",
          "commit",
          "-qm",
          "work",
        );
      }),
    );
    expect(report.trials[0]?.checks.map((c) => [c.name, c.passed])).toEqual([
      ["exam", true],
      ["whole", true],
    ]);
  });

  it("fails a change the factory's setup does not succeed on", async () => {
    const { report } = await runPast(
      past,
      works((cwd) => {
        write(cwd, { ...FIXED, "setup.mjs": "process.exit(4);\n" });
      }),
    );
    expect(report.trials[0]).toMatchObject({
      outcome: "fail",
      ran: true,
      checks: [],
    });
    expect(report.trials[0]?.reason).toContain("failed on the change");
  });
});

describe("what a trial's agent is told and given", () => {
  const past = usePastTask();

  it("is told of tests it cannot see, with the same names for every configuration, and not shown them", async () => {
    pastSuite(past, {
      suite: {
        configurations: [
          { name: "a" },
          {
            name: "b",
            workers: [{ worker: "implementer", model: "sonnet" }],
          },
        ],
      },
      xofs: { names: ["value (value.mjs)", "--wanted <n>"] },
    });
    const copies: string[] = [];
    const { agent } = await runPast(
      past,
      works((cwd) => {
        copies.push(allText(join(cwd, "..")));
      }),
    );
    const told = agent.calls.map((turn) => {
      const at = turn.prompt.indexOf("Make the value 2.");
      return turn.prompt.slice(at, turn.prompt.indexOf("<n>") + 3);
    });
    expect(told[0]).toBe(
      [
        "Make the value 2.",
        "",
        "## How the work is checked",
        "",
        "Tests that you cannot see will check your work after you have ended.",
        "They use these names, exactly as written:",
        "",
        "- value (value.mjs)",
        "- --wanted <n>",
      ].join("\n"),
    );
    expect(told).toEqual([told[0], told[0]]);
    for (const text of [...copies, ...agent.calls.map((c) => c.prompt)])
      for (const secret of [HIDDEN, RUN_EXAM.run, past.root])
        expect(text).not.toContain(secret);
  });

  it("does not start from an earlier conversation about the task", async () => {
    const first = await runPast(
      past,
      works(() => {}),
    );
    const again = await runPast(
      past,
      works(() => {}),
    );
    const turns = [...first.agent.calls, ...again.agent.calls];
    expect(turns).toHaveLength(2);
    // A conversation of its own, in a folder no agent has worked in.
    expect(new Set(turns.map((t) => t.sessionKey)).size).toBe(2);
    expect(new Set(turns.map((t) => t.cwd)).size).toBe(2);
    expect(turns.map((t) => t.replayContext)).toEqual([undefined, undefined]);
    for (const { taskId } of [...first.report.trials, ...again.report.trials])
      expect(past.bench.turns(taskId ?? "").map((t) => t.resumed)).toEqual([
        false,
      ]);
  });

  it("marks a trial that opened the repository's own pages, and does not fail it", async () => {
    const page = `https://github.com/${FIXTURE_KEY}/pull/7`;
    const { report, dir } = await runPast(
      past,
      works((cwd) => {
        write(cwd, FIXED);
        return reply.done(
          { summary: "done" },
          { toolCalls: [{ kind: "fetch", title: `Fetch ${page}` }] },
        );
      }),
    );
    expect(report.trials[0]).toMatchObject({
      outcome: "pass",
      ownPages: [page],
    });
    expect(read(dir, "report.md")).toContain(page);
  });
});

describe("the pages of a task's own repository", () => {
  const ref = {
    codeForge: "github.com",
    owner: "example",
    name: "shop",
    commit: "a".repeat(40),
    key: "example/shop",
  };

  it.each([
    "curl -s https://api.github.com/repos/example/shop/pulls",
    "curl https://raw.githubusercontent.com/example/shop/main/a.ts",
    "git clone git@github.com:example/shop.git",
    "gh pr view 7 -R example/shop",
  ])("finds one in: %s", (command) => {
    expect(ownPages([run(command)], [ref])).toHaveLength(1);
  });

  it.each([
    "curl https://github.com/example/shop-docs",
    "curl https://github.com/other/shop",
    "ls src/example/shop",
  ])("finds none in: %s", (command) => {
    expect(ownPages([run(command)], [ref])).toEqual([]);
  });

  it("leaves out a call that was refused", () => {
    const call = run("gh pr view 7 -R example/shop");
    expect(ownPages([{ ...call, permission: "denied" }], [ref])).toEqual([]);
  });
});
