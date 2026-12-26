// @module-tag protection
/**
 * Which changes wait for the forge's Linux and Windows before they land, and for how long
 * (`factory/land/full.mjs`; docs/delivery.md, "Full checks before the landing"). The list is the
 * factory's own; the script runs in a real repository with a fake `gh`.
 */
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { validateFactory } from "../../src/load/index.js";
import { riskConfig, ruleMatch } from "../../src/review/risk.js";
import { BESIDE } from "../helpers/beside.js";
import { git } from "../helpers/delivery.js";
import { fakeGh } from "../helpers/fake-gh.js";
import { commitAgain, refOf } from "../helpers/repo-again.js";
import { copyRepo } from "../helpers/repo-template.js";
import { present, useTemp } from "../runtime/helpers.js";
import { ownFactoryStages } from "../runtime/own-factory-yaml.js";
import {
  forge,
  type MadeRun,
  NO_BUILD,
  onWindows,
  type Red,
} from "./main-forge.js";

const SCRIPT = fileURLToPath(
  new URL("../../factory/land/full.mjs", import.meta.url),
);
const temp = useTemp("file");
const PATHS =
  ownFactoryStages()["full_checks"]?.["x-ofs"]?.run?.env?.["FULL_CHECK_PATHS"];
const RED = [onWindows("test/exec/store.test.ts")];

const Outputs = z.looseObject({
  result: z.string().optional(),
  checks: z.string().optional(),
  reason: z.string().default(""),
  flaky: z.array(z.string()).default([]),
  failures: z.array(z.looseObject({ name: z.string() })).default([]),
});

/** A task that changes `file`, and the stage's command with what the forge says. */
function changing(file: string) {
  const dir = temp("full");
  const repo = copyRepo(join(dir, "repo"), { "README.md": "demo\n" });
  const base = refOf(repo);
  commitAgain(repo, { [file]: "x\n" }, "Change it");
  const commit = refOf(repo);
  const gh = fakeGh(dir, []);
  const outputs = join(dir, "outputs.json");
  return {
    base,
    /** What the stage `mend` left in the git folder of a task that repairs main. */
    mends: (key: string) =>
      writeFileSync(
        join(repo, ".git", "ofs-mend.json"),
        JSON.stringify({ failures: [{ key, system: "Windows" }] }),
      ),
    asked: () =>
      gh
        .calls()
        .map(({ args }) => args.slice(0, 3).join(" "))
        .filter((words) => /^(?:run rerun|workflow run)/.test(words)),
    calls: () => gh.calls().length,
    look: async (
      runs: Omit<MadeRun, "sha">[],
      main: MadeRun[] = [{ id: 5, sha: base }],
    ) => {
      gh.script(
        forge({
          main,
          asked: { commit, runs: runs.map((run) => ({ ...run, sha: commit })) },
        }),
      );
      writeFileSync(outputs, "{}");
      const code = await new Promise<unknown>((done) => {
        const child = execFile(
          process.execPath,
          [SCRIPT],
          {
            cwd: repo,
            env: {
              ...process.env,
              ...gh.env,
              OFS_HOME: join(dir, "home"),
              OFS_OUTPUTS_FILE: outputs,
              OFS_TASK_BASE: base,
              OFS_TASK_BRANCH: "ofs/t-abc123",
              FULL_CHECK_PATHS: PATHS,
            },
          },
          () => done(child.exitCode),
        );
      });
      return {
        code,
        ...Outputs.parse(JSON.parse(readFileSync(outputs, "utf8"))),
      };
    },
  };
}

describe("the paths that wait", BESIDE, () => {
  it.each([
    "src/exec/store.ts",
    "src/exec/events/task.ts",
    "src/harness/permissions.ts",
    "src/exec/gates.ts",
    "factory/land/direct.mjs",
    ".github/workflows/ci.yml",
    "package.json",
    "app/package-lock.json",
  ])("AC2: %s waits until the forge has checked it", async (file) => {
    const task = changing(file);
    expect((await task.look([])).code).toBe(75);
    // Asked for once, however often it is looked at.
    expect((await task.look([])).code).toBe(75);
    expect((await task.look([{ id: 9, going: true }])).code).toBe(75);
    expect(task.asked()).toEqual(["workflow run ci.yml"]);
    const ended = await task.look([{ id: 9 }]);
    expect(ended).toMatchObject({ code: 0, result: "go", checks: "green" });
  });

  it.each(["src/cli/greet.ts", "app/src/pages/inbox/page.tsx", "docs/ui.md"])(
    "AC1: %s goes on at once, and the forge is not asked",
    async (file) => {
      const task = changing(file);
      const ran = await task.look([]);
      expect(ran).toMatchObject({ code: 0, result: "go", checks: "none" });
      expect(task.calls()).toBe(0);
    },
  );
});

describe("a red check of such a path", BESIDE, () => {
  it("AC2: runs once more, and then goes to the implementer with what failed", async () => {
    const task = changing("src/exec/store.ts");
    expect((await task.look([{ id: 9, red: RED }])).code).toBe(75);
    expect((await task.look([{ id: 9, red: RED }])).code).toBe(75);
    expect(task.asked()).toEqual(["run rerun 9"]);
    const ran = await task.look([{ id: 9, red: RED, attempt: 2 }]);
    expect(ran).toMatchObject({ code: 0, result: "red" });
    expect(ran.failures.map(({ name }) => name)).toEqual([
      "test/exec/store.test.ts > it works",
    ]);
  });

  it("AC8: names what passed the second time, and lands", async () => {
    const task = changing("src/exec/store.ts");
    await task.look([{ id: 9, red: RED }]);
    const ran = await task.look([{ id: 9, attempt: 2 }]);
    expect(ran).toMatchObject({ result: "go", checks: "green" });
    expect(ran.flaky).toEqual(["test/exec/store.test.ts > it works (Windows)"]);
  });

  it("AC2: waits while main fails the same, and then takes the mended main in", async () => {
    const task = changing("src/exec/store.ts");
    const red = [{ id: 9, red: RED, attempt: 2 }];
    const main = [{ id: 7, sha: task.base, red: RED }];
    expect((await task.look(red, main)).code).toBe(75);
    const mended = { id: 8, sha: "a".repeat(40) };
    const ran = await task.look(red, [mended, ...main]);
    expect(ran).toMatchObject({ code: 0, result: "behind", checks: "main" });
    // A branch that holds a green main has only itself to blame.
    const own = await task.look(red, [{ id: 8, sha: task.base }, ...main]);
    expect(own).toMatchObject({ code: 0, result: "red" });
  });
});

/** A run of the task's commit that failed in both attempts. */
const twice = (red: Red[]) => [{ id: 9, red, attempt: 2 }];

describe("a repair of main on such a path", BESIDE, () => {
  const OTHER = [onWindows("test/exec/log.test.ts")];

  it("goes back to its implementer with what it did not mend, and does not wait for itself", async () => {
    const task = changing("src/exec/store.ts");
    task.mends("Windows: test/exec/store.test.ts > it works");
    const main = [{ id: 7, sha: task.base, red: [...RED, ...OTHER] }];
    const ran = await task.look(twice(RED), main);
    expect(ran).toMatchObject({ code: 0, result: "red" });
    expect(ran.failures.map(({ name }) => name)).toEqual([
      "test/exec/store.test.ts > it works",
    ]);
  });

  it("does not wait for what another repair is there to mend, but for its own fault goes back", async () => {
    const task = changing("src/exec/store.ts");
    task.mends("Windows: test/exec/store.test.ts > it works");
    const main = [{ id: 7, sha: task.base, red: [...RED, ...OTHER] }];
    const ran = await task.look(twice(OTHER), main);
    expect(ran).toMatchObject({ code: 0, result: "go", checks: "main" });
    const broke = [onWindows("test/exec/new.test.ts")];
    const own = await task.look(
      [{ id: 10, red: [...OTHER, ...broke], attempt: 2 }],
      main,
    );
    expect(own).toMatchObject({ code: 0, result: "red" });
    expect(own.failures).toHaveLength(1);
  });

  it("AC2: does not go on while the build fails on main too, which hides whether it passes", async () => {
    const task = changing("src/exec/store.ts");
    task.mends("Windows: test/exec/store.test.ts > it works");
    const none = [{ ...NO_BUILD, job: "windows-checks" }];
    const main = [{ id: 7, sha: task.base, red: [...RED, ...none] }];
    const ran = await task.look(twice(none), main);
    expect(ran).toMatchObject({ code: 0, result: "red" });
  });
});

it("every path of the list is there, and is rated high", async () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const specs = (PATHS ?? "").split(/\s+/).filter(Boolean);
  expect(specs.length).toBeGreaterThan(20);
  const { effective } = await validateFactory(join(root, "factory"));
  const high = riskConfig(present(effective, "the factory")).rules.filter(
    ({ tier }) => tier === "high",
  );
  for (const spec of specs) {
    const files = git(root, "ls-files", "--", spec).split("\n").filter(Boolean);
    expect(files, spec).not.toEqual([]);
    for (const path of files) {
      const diff = { available: true, files: [{ path, added: 1, removed: 0 }] };
      expect(
        high.some((rule) => ruleMatch(rule, diff, []) !== undefined),
        path,
      ).toBe(true);
    }
  }
});
