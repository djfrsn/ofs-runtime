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
import { copyRepo } from "../helpers/repo-template.js";
import { writeRoles } from "../review/helpers.js";
import { MIXED } from "../review/machines.js";
import {
  edgesOf,
  FACTORY,
  ownFactorySettings,
  ownFactoryStages,
  readFactoryYaml,
  sparing,
} from "./own-factory-yaml.js";
import { cli, parseJson, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** What `ofs validate --json` says, as far as these tests read it. */
const ValidateReport = z.looseObject({
  valid: z.boolean(),
  errors: z.number(),
  diagnostics: z.array(z.looseObject({ code: z.string() })),
});

/** A command stage that lands or mends, as far as these tests read it. */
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
  it("is valid, with nothing but the known warning about the reviewer's adapter", async () => {
    const bare = await validate(temp("home"));
    expect(bare.valid, bare.out).toBe(true);
    expect(bare.diagnostics).toEqual([]);
    // On this repository's own machine the reviewer can run on Codex, which asks for no
    // permission, and so can whoever checks a merged change: the one warning the factory is known
    // to carry, for each of the two, and nothing else.
    const machine = temp("home");
    writeRoles(machine, {
      ...MIXED,
      reporter: { adapter: "claude-code", model: "haiku" },
    });
    const mapped = await validate(machine);
    expect(mapped.valid, mapped.out).toBe(true);
    expect(mapped.errors).toBe(0);
    expect(mapped.diagnostics.map((d) => d.code)).toEqual([
      "harness/permissions-not-enforced",
      "harness/permissions-not-enforced",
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
  // main before its check, so the check runs on what will land (docs/delivery.md).
  it("syncs the task's branch with main before the delivery check", () => {
    expect(ownFactoryStages()["deliver"]?.["x-ofs"]?.deliver).toMatchObject({
      rework: "implement",
      sync: true,
      base: "main",
    });
  });

  // The line of a landing that waits for a mend task stays the same for as long as that task is
  // open, and landings are held 28800 s at most (docs/delivery.md, "When the target branch is
  // red"): a shorter limit would fail every task that waits (651).
  it("lets a landing wait for as long as a mend task may hold landings", () => {
    expect(ownFactoryStages()["land"]?.["x-ofs"]?.["run"]).toMatchObject({
      retry: { unchangedSeconds: 28800, timeoutSeconds: 28800 },
    });
  });

  // Main moves by the check of this machine, so each of these belongs to the others: one of them
  // changed alone leaves landings that do not wait for a mend task, or a slot nobody gives back.
  it("lands on its own check, and holds landings while main is mended", () => {
    const stages = ownFactoryStages();
    const run = Object.fromEntries(
      ["land", "mend", "mend_revert"].map((name) => [
        name,
        LandingRun.parse(stages[name]?.["x-ofs"]?.["run"]),
      ]),
    );
    for (const [name, { env }] of Object.entries(run))
      expect(env.LAND_BY, name).toBe("direct");
    expect(new Set(Object.values(run).map((r) => r.env.LAND_CHECK)).size).toBe(
      1,
    );
    expect(run["land"]?.command).toBe("node factory/land/mend.mjs land");
    // The check and both runs of the recheck are inside the command: bounds that do not fit land
    // nothing. And `mend` tells by the check's bound alone when a slot was left.
    const { env, timeoutSeconds } = present(run["land"], "the landing's run");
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
      finally: [{ command: "node factory/land/mend.mjs release" }],
    });
  });

  // The step that takes a cancelled task out of the line is the `finally` of the test above.
  it("lands up to four waiting changes on one check", () => {
    const env = ownFactoryStages()["land"]?.["x-ofs"]?.run?.env;
    expect(env?.["LAND_BATCH"]).toBe("4");
    expect(env?.["LAND_MOVED_FULL_FILES"]?.split(" ")).toContain(
      "test/harness/fixtures/mock-agent.ts",
    );
  });

  it("polls main every minute, and lands a proven revert without asking", async () => {
    const { loaded } = await loadFactory(FACTORY);
    expect(loaded?.automations["self-healing"]?.data).toMatchObject({
      triggers: [{ schedule: { cron: "* * * * *" } }],
    });
    // Beside the strategy, and nowhere else: `mend.mjs` keeps it for the gate's condition.
    expect(ownFactoryStages()["mend"]?.["x-ofs"]?.run?.env).toMatchObject({
      MEND_STRATEGY: "strategy.revert-first.mjs",
      MEND_PROVEN_REVERT: "land",
    });
  });

  it("sends a broken landing to the implementer and asks a person only for a failed one", () => {
    const { land, deliver } = ownFactoryStages();
    expect(land?.["x-ofs"]).toMatchObject({
      maxVisits: 4,
      atVisitLimit: { accept: "merge" },
      run: { env: { LAND_RECHECK: expect.stringMatching(/recheck\.mjs$/) } },
    });
    expect(land?.to).toMatchObject([
      { stage: "deliver", "x-ofs": { when: { equals: "behind" } } },
      { stage: "implement", "x-ofs": { when: { equals: "broken" } } },
      { stage: "ship_note", "x-ofs": { when: { equals: "failed" } } },
      { stage: "end", "x-ofs": { when: { in: ["merged", "delivered"] } } },
    ]);
    // Nobody is asked at the gate again for a change that a person accepted before, and only then:
    // a change the gate let through unasked goes through it again.
    expect(deliver?.to).toMatchObject([
      {
        stage: "land",
        "x-ofs": { when: { gate: "ship", of: "ship", equals: "ship" } },
      },
      { stage: "ship_note" },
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
    /decision that contradicts the request .* severity `high` that names the gate/,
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

// The delivery's check is quick only because the landing runs the whole one on what lands
// (docs/delivery.md): with another way of landing it has to be the whole one again.
it("runs a quick check at the delivery, and the whole one before the review and wherever main is changed", () => {
  const stages = ownFactoryStages();
  const whole = /npm run check"?$/;
  const [delivery] = stages["deliver"]?.["x-ofs"]?.checks ?? [];
  expect(delivery?.["run"]).toMatch(/ofs exec --weight 6 -- .*:delivery"$/s);
  expect(stages["implement"]?.["x-ofs"]?.checks).toMatchObject([
    { run: expect.stringMatching(whole) },
  ]);
  for (const name of ["land", "mend", "mend_revert"])
    expect(stages[name]?.["x-ofs"]?.run?.env, name).toMatchObject({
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
    "failed-grades": "propose",
    issues: undefined,
    "qa-after-merge": undefined,
    "repeated-problems": "propose",
    "self-healing": "mend",
  });
});

/** A repository whose `mend.mjs` spares every check, and whether the delivery's check asks it. */
function sparingRepo(dir: string) {
  const repo = copyRepo(dir, { "factory/land/mend.mjs": "process.exit(0);\n" });
  const base = git(repo, "rev-parse", "HEAD");
  const spares = (OFS_TASK_BASE = base) =>
    spawnSync(sparing(), {
      cwd: repo,
      shell: true,
      env: { ...process.env, OFS_TASK_BASE },
    }).status === 0;
  return { repo, spares };
}

/** The part of a command that compares `factory/` with main's. */
const guard = (text: string) =>
  /const b=process\.env\.OFS_TASK_BASE,.*?here\(\)===there\(\)/s.exec(
    text,
  )?.[0];

describe("what this factory asks of a script in the task's worktree", () => {
  // Both ask a script of the task's worktree, and only when `factory/` there is main's own.
  it("compares factory/ with main's in the same words before the check and at the gate", () => {
    const openIf = z
      .looseObject({
        gates: z.object({
          ship: z.looseObject({
            "x-ofs": z.looseObject({ openIf: z.object({ run: z.string() }) }),
          }),
        }),
      })
      .parse(ownFactoryStages()["ship"]).gates.ship["x-ofs"].openIf.run;
    expect(guard(openIf)).toBeDefined();
    expect(guard(sparing())).toBe(guard(openIf));
  });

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
  it("takes CRLF for a line end and a lone CR for a change", () => {
    const { repo, spares } = sparingRepo(join(temp("ends"), "repo"));
    const script = join(repo, "factory/land/mend.mjs");
    writeFileSync(script, "process.exit(0);\r\n");
    expect(spares()).toBe(true);
    writeFileSync(script, "process.exit(0);\r\r\n");
    expect(spares()).toBe(false);
  });
});
