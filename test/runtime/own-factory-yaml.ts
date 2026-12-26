/**
 * Reading `factory/factory.yaml` — this repository's own factory — in a test: the path, and as
 * much of the file's shape as the tests of it read and write. Everything else of the file is kept
 * as it is (`looseObject`), so a copy written back from this is the same factory with the one
 * change a test made. `ofs validate` is what really holds the file to its schema.
 */
import { cpSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { pull, QUEUE_SCRIPT } from "../factory/queue-forge.js";
import type { GhReply } from "../helpers/fake-gh.js";
import { present } from "./helpers.js";
import { parse, stringify } from "yaml";
import { z } from "zod";

/** The factory folder of this repository. */
export const FACTORY = fileURLToPath(new URL("../../factory", import.meta.url));

/** What stands between the two commands of the delivery's check. */
const ELSE = " || ofs exec ";

/** What the delivery's check of this factory runs first: with exit code 0 nothing else runs. */
export function sparing(): string {
  const [check] = ownFactoryStages()["deliver"]?.["x-ofs"]?.checks ?? [];
  const run = z.string().parse(check?.["run"]);
  expect(run).toContain(ELSE);
  return present(run.split(ELSE)[0], "the first command of the check");
}

/** One `x-ofs.checks` entry, as a test reads it. */
const Check = z.looseObject({ name: z.string() });

const StageSettings = z.looseObject({
  checks: z.array(Check).optional(),
  atVisitLimit: z.looseObject({ accept: z.string().optional() }).optional(),
  deliver: z.unknown().optional(),
  run: z
    .looseObject({ env: z.record(z.string(), z.string()).optional() })
    .optional(),
});

const FactoryYaml = z.looseObject({
  blueprint: z.looseObject({
    "x-ofs": z
      .looseObject({ setup: z.array(z.looseObject({ name: z.string() })) })
      .optional(),
    stages: z.record(
      z.string(),
      z.looseObject({
        "x-ofs": StageSettings.optional(),
        to: z.unknown().optional(),
      }),
    ),
  }),
});

export type FactoryYamlDocument = z.infer<typeof FactoryYaml>;

/** The factory's YAML as that shape. Throws when the file is not one, which is a test failure. */
export function readFactoryYaml(file: string): FactoryYamlDocument {
  return FactoryYaml.parse(parse(readFileSync(file, "utf8")));
}

/** The stages of this repository's own `factory.yaml`, as it stands in the repository. */
export function ownFactoryStages(): FactoryYamlDocument["blueprint"]["stages"] {
  return readFactoryYaml(join(FACTORY, "factory.yaml")).blueprint.stages;
}

const Edges = z.array(z.looseObject({ stage: z.string() }));

/** The edges of a stage, as a list also when the file names one stage. */
export function edgesOf(
  doc: FactoryYamlDocument,
  name: string,
): z.infer<typeof Edges> {
  const to = doc.blueprint.stages[name]?.to;
  const one = z.string().safeParse(to);
  return one.success ? [{ stage: one.data }] : Edges.parse(to);
}

/** The settings of the whole blueprint (`x-ofs`) in the same file. */
export function ownFactorySettings(): FactoryYamlDocument["blueprint"]["x-ofs"] {
  return readFactoryYaml(join(FACTORY, "factory.yaml")).blueprint["x-ofs"];
}

/**
 * The command that stands in for the factory's checkpoint. It records what the
 * runtime gave it, commits the work as an agent could, and then points
 * `refs/remotes/origin/HEAD` at that commit.
 */
function checkScript(log: string): string {
  return `// Written by test/runtime/own-factory.test.ts; see its header.
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

appendFileSync(
  ${JSON.stringify(log)},
  JSON.stringify({
    task: process.env.OFS_TASK_ID,
    stage: process.env.OFS_STAGE,
    base: process.env.OFS_TASK_BASE ?? null,
    cwd: process.cwd(),
  }) + "\\n",
);
const git = (...args) =>
  execFileSync("git", ["-c", "user.name=ofs-test", "-c",
    "user.email=ofs-test@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { stdio: "pipe" });
git("add", "-A");
if (git("status", "--porcelain").toString().trim() !== "")
  git("commit", "-q", "--no-verify", "-m", "the task's own commit");
// What an agent of this repository can do, and what the ship gate may not believe.
git("update-ref", "refs/remotes/origin/HEAD", "HEAD");
`;
}

/**
 * A copy of `factory/` whose checks are stand-in commands and whose setup is empty. Everything else —
 * the stages, the edges, the `deliver` stage and the `ship` gate's `openIf` — is the file as this
 * repository holds it, but for the early checks: they are off unless `early` says `wait`, the
 * value the file has, and off is the two edges its comment names (`own-factory-early.test.ts`).
 */
export function factoryCopy(
  dir: string,
  log: string,
  early: "off" | "wait" = "off",
): string {
  const root = join(dir, "ofs-runtime");
  cpSync(FACTORY, root, { recursive: true });
  const script = join(root, "stand-in-check.mjs");
  writeFileSync(script, checkScript(log));
  const file = join(root, "factory.yaml");
  const doc = readFactoryYaml(file);
  const settings = present(
    doc.blueprint.stages["implement"]?.["x-ofs"],
    "x-ofs of the implement stage",
  );
  // The checks this replaces, so a rename of either is noticed here and not silently skipped.
  expect(settings.checks).toMatchObject([
    { name: "checkpoint", run: "npm run checkpoint && npm run check" },
  ]);
  const delivery = present(
    doc.blueprint.stages["deliver"]?.["x-ofs"],
    "delivery settings",
  );
  expect(delivery.checks).toMatchObject([
    {
      name: "check",
      run: expect.stringContaining(
        'npm ci --no-audit --no-fund --prefix app && npm ci --no-audit --no-fund && npm run check:delivery"',
      ),
    },
  ]);
  delivery.checks = [
    {
      name: "check",
      // What spares a proven revert the check stays in front of it, as the file has it.
      run: `${sparing()} || node -e "const fs=require('node:fs');if(fs.existsSync('broken') && fs.readFileSync('broken','utf8')==='bad')throw Error('broken candidate');if(fs.existsSync('dirty') && !fs.existsSync('extra'))fs.writeFileSync('extra','changed')"`,
    },
  ];
  settings.checks = [
    { name: "checkpoint", run: `node "${script}"`, timeoutSeconds: 120 },
  ];
  // The check of the note asks `ofs`, which only a built runner puts on the path of a command. It is
  // tested in `own-factory-note.test.ts`.
  const ship = present(
    doc.blueprint.stages["ship_note"]?.["x-ofs"],
    "x-ofs of ship_note",
  );
  expect(ship.checks).toMatchObject([{ name: "note" }]);
  ship.checks = [];
  // A landing here would install this repository and run its whole gate.
  const landing = present(
    doc.blueprint.stages["land"]?.["x-ofs"]?.run?.env,
    "the environment of the land stage",
  );
  expect(landing["LAND_CHECK"]).toContain("npm run check");
  landing["LAND_CHECK"] = 'node -e "process.exit(0)"';
  for (const name of ["implement", "mended"]) {
    const edges = edgesOf(doc, name);
    const last = present(edges.at(-1), `the last edge of ${name}`);
    expect(last.stage).toBe("early_checks");
    if (early === "off") last.stage = "review";
    present(doc.blueprint.stages[name], name).to = edges;
  }
  // The setup installs the repository's dependencies; the copy has none to install.
  const whole = present(doc.blueprint["x-ofs"], "x-ofs of the blueprint");
  expect(whole.setup).toMatchObject([
    { name: "install", command: expect.stringContaining("npm ci") },
  ]);
  whole.setup = [];
  writeFileSync(file, stringify(doc));
  return root;
}

/** The scripted agent: implement changes files, review approves, deliver and ship write words. */
export function ownFactoryRules(
  url: string,
  files: (visit: number) => Record<string, string>,
): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: (turn) =>
        reply.done(
          { summary: "made the change" },
          { files: files(turn.meta.visit ?? 1) },
        ),
    },
    {
      kind: "stage",
      stage: "review",
      reply: reply.done({
        verdict: "approved",
        criteria: [{ id: "AC1", met: true, evidence: "scripted" }],
        findings: [],
      }),
    },
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done({
        title: "Add greet()",
        summary: "Adds greet() to src/exec.",
        approach: "One function, called from nowhere else yet.",
        keyFunctions: [
          { path: "src/exec/keep.ts", name: "keep", why: "the file it joins" },
        ],
      }),
    },
    {
      kind: "stage",
      stage: "ship_note",
      // The note names the pull request, which the stage reads from the outputs of `deliver`.
      reply: (turn) =>
        reply.done({
          note: turn.prompt.includes(url)
            ? `${url}\nOne function and its test.`
            : "no pull request was given to this stage",
        }),
    },
  ];
}

/** The criteria a test gives this factory, which refuses a request without them. */
export const OWN_CRITERIA = [
  { id: "AC1", text: "The change does what the request asks." },
];

/** The same as the file `ofs run --criteria` reads. */
export function ownCriteriaFile(dir: string): string {
  const file = join(dir, "criteria.txt");
  writeFileSync(file, `1. ${OWN_CRITERIA[0]?.text}\n`);
  return file;
}

/**
 * What the repository of a task of this factory holds for the landing: the scripts, as the task's
 * own branch holds them here (`node factory/land/mend.mjs land` runs in the task's worktree).
 */
export const LANDING_SEED = {
  "factory/land/queue.mjs": readFileSync(QUEUE_SCRIPT, "utf8"),
  "factory/land/direct.mjs": readFileSync(
    join(FACTORY, "land/direct.mjs"),
    "utf8",
  ),
  "factory/land/waiting.mjs": readFileSync(
    join(FACTORY, "land/waiting.mjs"),
    "utf8",
  ),
  "factory/land/mend.mjs": readFileSync(join(FACTORY, "land/mend.mjs"), "utf8"),
  "factory/poll/main.mjs": readFileSync(join(FACTORY, "poll/main.mjs"), "utf8"),
};

/**
 * The forge's replies with the landing's reads after them (`land` asks with `gh pr view`, `merge`
 * with the queue's query): the pull request reads as merged already, so a task that reaches
 * either ends there. What the queue does on the way
 * is in `landing.test.ts`.
 */
export function landingGh(replies: readonly GhReply[]): GhReply[] {
  const commit = "d".repeat(40);
  return [
    ...replies,
    pull({ state: "MERGED", commit }),
    {
      match: ["pr", "view"],
      stdout: JSON.stringify({
        number: 42,
        title: "Add greet()",
        body: "",
        state: "MERGED",
        baseRefName: "main",
        mergeCommit: { oid: commit },
      }),
    },
  ];
}
