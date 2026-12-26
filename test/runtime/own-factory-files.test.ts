/**
 * The files of this repository's own factory (`factory/`): it validates with nothing but the one
 * warning it is known to carry, work accepted at a visit limit is delivered, and no stage prompt
 * tells an agent to build a range from a ref the task itself can move. A run of the factory is in
 * `own-factory.test.ts`.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadFactory } from "../../src/load/index.js";
import { git } from "../helpers/delivery.js";
import { commitAgain } from "../helpers/repo-again.js";
import { copyRepo } from "../helpers/repo-template.js";
import { writeRoles } from "../review/helpers.js";
import { MIXED } from "../review/machines.js";
import {
  edgesOf,
  FACTORY,
  ownFactorySettings,
  ownFactoryStages,
  readFactoryYaml,
} from "./own-factory-yaml.js";
import { cli, parseJson, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** What `ofs validate --json` says, as far as these tests read it. */
const ValidateReport = z.looseObject({
  valid: z.boolean(),
  errors: z.number(),
  diagnostics: z.array(z.looseObject({ code: z.string() })),
});

/** The command of the stage that lands, as far as these tests read it. */
const LandingRun = z.looseObject({
  command: z.string(),
  timeoutSeconds: z.number(),
  env: z.looseObject({
    LAND_BY: z.string(),
    LAND_CHECK: z.string(),
    LAND_CHECK_TIMEOUT_SECONDS: z.string(),
    LAND_RECHECK_TIMEOUT_SECONDS: z.string().optional(),
    LAND_MOVED_CHECK_TIMEOUT_SECONDS: z.string().optional(),
  }),
});

/** `ofs validate factory/ --json` on a machine whose `$OFS_HOME` is `home` and that has Codex's program. */
async function validate(home: string) {
  const bin = temp("bin");
  writeFileSync(join(bin, "codex-acp"), "");
  chmodSync(join(bin, "codex-acp"), 0o755);
  const env = { PATH: [bin, process.env["PATH"] ?? ""].join(delimiter) };
  const r = await cli(["validate", FACTORY, "--json"], { home, env });
  return { out: r.out, ...parseJson(ValidateReport, r.out) };
}

describe("factory/", () => {
  it("is valid, with nothing but the known warnings", async () => {
    const bare = await validate(temp("home"));
    expect(bare.valid, bare.out).toBe(true);
    // Its implementer still has the older name of its role, `x-role: worker`: a change of `factory/`
    // that writes `implementer` takes the code out here and below.
    expect(bare.diagnostics.map((d) => d.code)).toEqual(["x-ofs/old-role"]);
    // On this repository's own machine the reviewer can run on Codex, which asks for no
    // permission, and so can whoever checks a merged change: one warning for each of the two.
    const machine = temp("home");
    const { worker, ...others } = MIXED;
    writeRoles(machine, {
      ...others,
      implementer: worker,
      reporter: { adapter: "claude-code", model: "haiku" },
    });
    const mapped = await validate(machine);
    expect(mapped.valid, mapped.out).toBe(true);
    expect(mapped.errors).toBe(0);
    expect(mapped.diagnostics.map((d) => d.code).toSorted()).toEqual([
      "harness/permissions-not-enforced",
      "harness/permissions-not-enforced",
      "x-ofs/old-role",
    ]);
  });

  it("accepts work at the visit limit into a stage that delivers it", () => {
    const stages = ownFactoryStages();
    const accept = present(
      stages["implement"]?.["x-ofs"]?.atVisitLimit?.accept,
      "the accept target of implement",
    );
    // Work a person accepts at the limit reaches the gate as a pull request like any other
    // change: the stage it goes to delivers (decision 352).
    expect(stages[accept]?.["x-ofs"]?.deliver).toBeDefined();
  });

  // Other pull requests merge while a task runs: the delivery brings the branch up to date with
  // main, so a conflict is found before the landing (docs/delivery.md).
  it("syncs the task's branch with main at the delivery", () => {
    expect(ownFactoryStages()["deliver"]?.["x-ofs"]?.deliver).toMatchObject({
      rework: "implement",
      sync: true,
      base: "main",
    });
  });

  // What a landing says while it waits its turn may stay the same for long: a limit shorter than the
  // stage's own would fail a task that only waits (651).
  it("lets a landing wait its turn for as long as the stage may take", () => {
    expect(ownFactoryStages()["land"]?.["x-ofs"]?.["run"]).toMatchObject({
      retry: { unchangedSeconds: 28800, timeoutSeconds: 28800 },
    });
  });

  it("lands on its own check, within the bounds of the stage", () => {
    const { command, env, timeoutSeconds } = LandingRun.parse(
      ownFactoryStages()["land"]?.["x-ofs"]?.["run"],
    );
    expect(env.LAND_BY).toBe("direct");
    expect(command).toBe("node factory/land/mend.mjs land");
    // The check and both runs of the recheck are inside the command: bounds that do not fit land
    // nothing.
    const check = Number(env.LAND_CHECK_TIMEOUT_SECONDS);
    const recheck = Number(env.LAND_RECHECK_TIMEOUT_SECONDS);
    expect(timeoutSeconds).toBeGreaterThanOrEqual(check + 2 * recheck + 300);
    expect(recheck).toBeLessThanOrEqual(check);
    // And the short check, and all three again, when main moved after a check at its bound.
    const moved = Number(env.LAND_MOVED_CHECK_TIMEOUT_SECONDS);
    expect(timeoutSeconds).toBeGreaterThan(
      check + moved + check + 2 * recheck + 300,
    );
    expect(moved).toBeLessThanOrEqual(check);
    expect(ownFactorySettings()).toMatchObject({
      finally: [{ command: "node factory/land/direct.mjs release" }],
    });
  });

  // The step that takes a cancelled task out of the line is the `finally` of the test above.
  it("AC6: lands up to sixteen waiting changes on one check", () => {
    const env = ownFactoryStages()["land"]?.["x-ofs"]?.run?.env;
    expect(env?.["LAND_BATCH"]).toBe("16");
    expect(env?.["LAND_MOVED_FULL_FILES"]?.split(" ")).toContain(
      "test/harness/fixtures/mock-agent.ts",
    );
  });

  it("AC4: polls main every minute, and starts its repair first in line", async () => {
    const { loaded } = await loadFactory(FACTORY);
    expect(loaded?.automations["self-healing"]?.data).toMatchObject({
      triggers: [{ schedule: { cron: "* * * * *" } }],
      "x-ofs": { poll: { urgent: true } },
    });
  });

  it("asks a person after the delivery, once for a change that was accepted", () => {
    // Nobody is asked at the gate again for a change that a person accepted before, and only then:
    // a change the gate let through unasked goes through it again.
    expect(ownFactoryStages()["deliver"]?.to).toMatchObject([
      { stage: "end", "x-ofs": { when: { equals: "nothing" } } },
      { stage: "ship_facts", "x-ofs": { when: { of: "mend" } } },
      {
        stage: "land",
        "x-ofs": { when: { gate: "ship", of: "ship", equals: "ship" } },
      },
      { stage: "ship_facts" },
    ]);
    expect(ownFactoryStages()["ship_facts"]?.to).toBe("ship");
  });

  it("sends a broken landing to the implementer and asks a person only for a failed one", () => {
    const { land } = ownFactoryStages();
    expect(land?.["x-ofs"]).toMatchObject({
      maxVisits: 4,
      atVisitLimit: { accept: "merge" },
      run: { env: { LAND_RECHECK: expect.stringMatching(/recheck\.mjs$/) } },
    });
    expect(land?.to).toMatchObject([
      { stage: "deliver", "x-ofs": { when: { equals: "behind" } } },
      { stage: "implement", "x-ofs": { when: { equals: "broken" } } },
      { stage: "ship_facts", "x-ofs": { when: { equals: "failed" } } },
      { stage: "mend", "x-ofs": { when: { of: "mend" } } },
      { stage: "end", "x-ofs": { when: { in: ["merged", "delivered"] } } },
    ]);
  });

  // What a person reads at the gate must not be built from a ref the task can move: a note or a
  // description computed from `git merge-base HEAD origin/HEAD` can describe a diff that is not
  // the change, as the gate's own condition once did (E6).
  it("tells no stage to build a range with git merge-base", () => {
    const dir = join(FACTORY, "stages");
    const prompts = readdirSync(dir).map((name) => ({
      name,
      text: readFileSync(join(dir, name), "utf8"),
    }));
    expect(prompts.length).toBeGreaterThan(0);
    for (const prompt of prompts)
      expect(prompt.text, prompt.name).not.toContain("merge-base");
  });
});

// The install builds, and a main that does not build is what one of these tasks has to take back.
it.skipIf(process.platform === "win32")(
  "AC5: starts a task also when main does not build, and none when nothing can be installed",
  () => {
    const setup = z
      .array(z.looseObject({ command: z.string() }))
      .parse(ownFactorySettings()?.setup);
    const command = present(setup[0], "the setup").command;
    const installs = (npm: string) => {
      const bin = temp("npm");
      writeFileSync(join(bin, "npm"), `#!/bin/sh\n${npm}\n`, { mode: 0o755 });
      const path = [bin, process.env["PATH"]].join(delimiter);
      return spawnSync("sh", ["-c", command], { env: { PATH: path } }).status;
    };
    // Without scripts the package is not built.
    expect(
      installs(
        'case "$*" in *--prefix*|*--ignore-scripts*) exit 0;; esac; exit 1',
      ),
    ).toBe(0);
    expect(installs("exit 1")).not.toBe(0);
  },
);

/** A file, by its path from `factory/`, with every run of blanks and line ends as one blank. */
const words = (file: string): string =>
  readFileSync(join(FACTORY, file), "utf8").replaceAll(/\s+/g, " ");

// A review asked again for what a person had decided (task t-t65xtr, docs/dogfood.md). What the
// runtime shows the reviewer is in `blocked.test.ts`.
it("tells the implementer to name a decision of the gate blocked, and the reviewer that it settles its question", () => {
  const implement = words("stages/implement.md");
  expect(implement).toContain("`go-on`, the summary of that visit and of");
  expect(implement).toContain(
    "`Decided at the gate blocked (<gate id>): <the answer's text, or the recommended answer where the text was empty>`",
  );
  const review = words("stages/review.md");
  expect(review).toContain('The section "Decisions given at a gate"');
  expect(review).toContain("it settles the question it answers");
  expect(review).toContain('"met by the decision at gate <id>"');
  expect(review).toMatch(
    /decision that contradicts the request .* report it once, as a finding of severity `low` that names the gate, with `blocks: "none"`/,
  );
  const record = words("../docs/dogfood.md");
  expect(record).toMatch(/## The gate `blocked`: .*t-t65xtr/);
});

it("tells the implementer which required test holds the browser suite's lists of states", () => {
  const test = "app/src/workbench/browser-lists.test.ts";
  expect(words("stages/implement.md")).toContain(
    `When you change a page of the control room or a \`*.bench.tsx\` or \`*.bench.ts\` file, run \`${test}\``,
  );
  expect(existsSync(join(FACTORY, "..", test))).toBe(true);
});

// The owner, 2026-12-25: tests run twice, when the implementer runs them and at the landing.
it("AC1: runs the whole suite at the landing and no test after the implementer's turn before it", () => {
  const stages = ownFactoryStages();
  const whole = /npm run check\b(?!:)/;
  expect(stages["review"]?.["x-ofs"]?.checks).toBeUndefined();
  // After a turn, and after main is merged in at the delivery: the format, the types and the lint
  // only, which take seconds.
  for (const name of ["implement", "deliver"]) {
    const fast = stages[name]?.["x-ofs"]?.checks ?? [];
    expect(
      fast.map((check) => check.name),
      name,
    ).toEqual(["fast"]);
    expect(JSON.stringify(fast), name).not.toMatch(
      /vitest|\btest\b|checkpoint/,
    );
    expect(fast[0]?.["timeoutSeconds"], name).toBeLessThanOrEqual(120);
  }
  expect(words("stages/implement.md")).toContain(
    "`npm run checkpoint` is the last thing you run in every turn that changed code",
  );
  expect(words("stages/review.md")).toContain("Run no tests");
  const runs = Object.entries(stages).filter(([, stage]) =>
    whole.test(JSON.stringify(stage)),
  );
  expect(runs.map(([name]) => name)).toEqual(["land"]);
  expect(stages["land"]?.["x-ofs"]?.run?.env).toMatchObject({
    LAND_BY: "direct",
    LAND_CHECK: expect.stringMatching(whole),
  });
});

// A task shares the machine, so a budget measured on one is no verdict and its wait for the whole
// pool costs minutes (docs/dogfood.md, "Budgets are not measured on a task"). Only a task that the
// automation `after-landing` starts, to mend a broken budget, is measured.
it("brings no task but one of the automation after-landing to a stage that measures", async () => {
  const doc = readFactoryYaml(join(FACTORY, "factory.yaml"));
  const names = Object.keys(doc.blueprint.stages);
  expect(
    names.filter((name) =>
      JSON.stringify(doc.blueprint.stages[name]).includes("guarantees/"),
    ),
  ).toEqual(["mended"]);

  // The one edge to `mended` needs an output of `broken`, and no edge and no start leads there.
  const into = (target: string) =>
    names.flatMap((from) =>
      edgesOf(doc, from)
        .filter(({ stage }) => stage === target)
        .map((edge) => ({ from, ...edge })),
    );
  expect(into("mended")).toMatchObject([
    {
      from: "implement",
      "x-ofs": { when: { output: "mend", of: "broken", equals: true } },
    },
  ]);
  expect(into("broken")).toEqual([]);
  expect(doc.blueprint["start"]).toEqual({ to: "implement" });
  const { loaded } = await loadFactory(FACTORY);
  const starts = Object.entries(loaded?.automations ?? {}).map(
    ([name, { data }]) => [name, data["stage"]],
  );
  expect(Object.fromEntries(starts)).toEqual({
    "after-landing": "broken",
    "checking-cost": undefined,
    deploys: "deploy",
    "failed-grades": "propose",
    issues: undefined,
    "qa-after-merge": undefined,
    releases: "tested",
    "repeated-problems": "propose",
    "self-healing": "mend",
    "send-backs": "send_backs",
    "small-findings": undefined,
    "test-times": "test_times",
  });
});

/**
 * What asks `mend.mjs` at the ship gate, in a repository where that script always says that nobody is
 * asked. The commit after the base touches `src/`, so the gate opens whenever the script is not asked.
 */
function sparingRepo(
  dir: string,
  scripts: Record<string, string> = {
    "factory/land/mend.mjs": "process.exit(0);\n",
  },
) {
  const repo = copyRepo(dir, scripts);
  const base = git(repo, "rev-parse", "HEAD");
  commitAgain(repo, { "src/a.ts": "export const a = 1;\n" }, "Change it");
  const opens = openIf();
  const spares = (OFS_TASK_BASE = base) =>
    spawnSync(opens, {
      cwd: repo,
      shell: true,
      env: { ...process.env, OFS_TASK_BASE },
    }).status === 1;
  return { repo, spares };
}

/** The condition of the ship gate. */
const openIf = (): string =>
  z
    .looseObject({
      gates: z.object({
        ship: z.looseObject({
          "x-ofs": z.looseObject({ openIf: z.object({ run: z.string() }) }),
        }),
      }),
    })
    .parse(ownFactoryStages()["ship"]).gates.ship["x-ofs"].openIf.run;

describe("what the ship gate asks of a script in the task's worktree", () => {
  it("asks mend.mjs only while every file of factory/ is main's own, as it is on disk", () => {
    const { repo: dir, spares } = sparingRepo(join(temp("asks"), "repo"));
    expect(spares()).toBe(true);
    expect(spares("")).toBe(false);

    const more = join(dir, "factory", "new.mjs");
    writeFileSync(more, "");
    expect(spares()).toBe(false);
    rmSync(more);
    expect(spares()).toBe(true);

    // An index that hides the change from `git diff`.
    const script = "factory/land/mend.mjs";
    git(dir, "update-index", "--assume-unchanged", script);
    writeFileSync(join(dir, script), "process.exit(0); // mine\n");
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(spares()).toBe(false);
  });

  // A script that is a link imports what stands beside its real file, which is the task's own.
  // Windows lets only some accounts make a link.
  it
    .skipIf(process.platform === "win32")
    .each(["factory/land/mend.mjs", "factory/land", "factory"])(
    "does not ask it while %s is a link to an identical copy",
    (path) => {
      const { repo, spares } = sparingRepo(join(temp("links"), "repo"));
      expect(spares()).toBe(true);
      const real = join(repo, path);
      const copy = join(temp("copy"), "copy");
      cpSync(real, copy, { recursive: true });
      rmSync(real, { recursive: true });
      symlinkSync(copy, real);
      expect(spares()).toBe(false);
    },
  );

  // A checkout may write every line end as CRLF; a lone CR is a line end to node and not to git.
  it("AC5: believes facts.mjs only while every file of factory/ is main's own", () => {
    const { repo, spares } = sparingRepo(join(temp("facts"), "repo"), {
      "factory/land/mend.mjs": "process.exit(1);\n",
      "factory/ship/facts.mjs": "process.exit(0);\n",
    });
    expect(spares()).toBe(true);
    // Committed by the task, as a change of the rule that the task itself brings would be.
    const mine = { "factory/ship/facts.mjs": "process.exit(0); // mine\n" };
    commitAgain(repo, mine, "Change the rule");
    expect(spares()).toBe(false);
  });

  it("takes CRLF for a line end and a lone CR for a change", () => {
    const { repo, spares } = sparingRepo(join(temp("ends"), "repo"));
    const script = join(repo, "factory/land/mend.mjs");
    writeFileSync(script, "process.exit(0);\r\n");
    expect(spares()).toBe(true);
    writeFileSync(script, "process.exit(0);\r\r\n");
    expect(spares()).toBe(false);
  });
});
