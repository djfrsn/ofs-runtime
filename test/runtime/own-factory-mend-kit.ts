/**
 * What the tests of this repository's own factory with a red target branch share
 * (`own-factory-mend.test.ts`, `own-factory-mend-proof.test.ts`): a copy of `factory/` with one
 * fake check, a remote that somebody's landing broke, a fake `gh` as the forge, and the scripted
 * agent.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { git, makeDeliveryRepos, mapRoles } from "../helpers/delivery.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import { commitAgain, putOn, refOf } from "../helpers/repo-again.js";
import { copyCheckout } from "../helpers/repo-template.js";
import { setupShellGh } from "../helpers/fake-gh-shell.js";
import { commitAt, mainIs, redAgain } from "../factory/mend-forge.js";
import {
  FACTORY,
  factoryCopy,
  landingGh,
  ownFactoryRules,
  sparing,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, gateIdFrom, present, useTemp } from "./helpers.js";

export const temp = useTemp("file");
export const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const ROOT = dirname(fileURLToPath(new URL("../../factory", import.meta.url)));

/** What the stages `mend` and `land` run, as the task's worktree holds it. */
const SCRIPTS = Object.fromEntries(
  [
    "factory/land/direct.mjs",
    "factory/land/mend.mjs",
    "factory/land/queue.mjs",
    "factory/land/strategy.mjs",
    "factory/land/strategy.fix-first.mjs",
    "factory/land/strategy.revert-first.mjs",
    "factory/land/waiting.mjs",
    "factory/poll/main.mjs",
  ].map((path) => [path, readFileSync(join(ROOT, path), "utf8")]),
);
export const SEED = {
  ...SCRIPTS,
  "factory/factory.yaml": readFileSync(join(FACTORY, "factory.yaml"), "utf8"),
  // The file the scripted delivery names as the one that carries the change.
  "src/exec/keep.ts": "export const keep = 1;\n",
};

const Yaml = z.looseObject({
  blueprint: z.looseObject({
    stages: z.record(
      z.string(),
      z.looseObject({
        "x-ofs": z
          .looseObject({
            run: z
              .looseObject({
                command: z.string(),
                env: z.record(z.string(), z.string()).default({}),
              })
              .optional(),
          })
          .optional(),
      }),
    ),
  }),
});

/**
 * The copy with one fake check for the mending, the delivery and the landing, which writes a line
 * to `checks` for each run, and the key the runtime's own CLI would give.
 */
export function mendingCopy(
  red: string,
  strategy: string,
  proven: string,
  checks: string,
): string {
  const root = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  const script = join(root, "fake-check.cjs");
  writeFileSync(
    script,
    `const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(checks)}, "ran\\n");
const file = "broken.txt";
process.exit(fs.existsSync(file) && fs.readFileSync(file, "utf8") === "x\\n" ? 1 : 0);`,
  );
  const file = join(root, "factory.yaml");
  const doc = Yaml.parse(parse(readFileSync(file, "utf8")));
  const delivery = present(
    doc.blueprint.stages["deliver"]?.["x-ofs"],
    "the settings of deliver",
  );
  delivery["checks"] = [
    { name: "check", run: `${sparing()} || node "${script}"` },
  ];
  for (const name of ["mend", "mend_revert", "land"]) {
    const env = present(
      doc.blueprint.stages[name]?.["x-ofs"]?.run?.env,
      `the environment of ${name}`,
    );
    env["LAND_CHECK"] = `node "${script}"`;
    if (name === "land") continue;
    env["MEND_KEY"] = `${red}:test`;
    env["MEND_STRATEGY"] = strategy;
    if (name === "mend") env["MEND_PROVEN_REVERT"] = proven;
  }
  writeFileSync(file, stringify(doc));
  return root;
}

/** The pull request of the task as `gh pr view` reads it, for a landing that really lands. */
const OPEN = [
  {
    match: ["pr", "view"],
    stdout: JSON.stringify({
      number: 42,
      title: "Add greet()",
      body: "",
      state: "OPEN",
      baseRefName: "main",
      mergeCommit: null,
    }),
  },
  { match: ["pr", "close"] },
];

/** The forge after the rerun failed; `lands`: the pull request is open when the task lands. */
const forgeOf = (green: string, red: string, tip: string, lands: boolean) =>
  landingGh([
    mainIs([{ oid: red, checks: [{ how: "FAILURE" }] }]),
    ...redAgain(red),
    ...(tip === red ? [] : [commitAt(tip, [{ how: "FAILURE" }])]),
    ...(lands ? OPEN : []),
    commitAt(green, [{}]),
    ...noPrThen(42, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
  ]);

/** Another change, which reaches main after the gate has let the task by, just before it lands. */
export interface Meanwhile {
  path: string;
  /** Left out: the landing has no check, so it is the delivery that takes the change in. */
  checked?: boolean;
}

/**
 * Has the copy's stage `land` put the change on main first, on its first run. The landing's check
 * then fails while main has `needs.txt` and not the `broken.txt` it needs.
 */
function moveBeforeLanding(
  root: string,
  remote: string,
  { path, checked = false }: Meanwhile,
) {
  const other = join(temp("next"), "work");
  git(temp("clone"), "clone", "-q", remote, other);
  const red = git(other, "rev-parse", "HEAD");
  writeFileSync(join(other, path), "meanwhile\n");
  git(other, "add", ".");
  git(other, "commit", "-q", "-m", "Land meanwhile");
  git(other, "push", "-q", "origin", "HEAD:refs/kept/next");
  const next = git(other, "rev-parse", "HEAD");

  const check = join(root, "landing-check.cjs");
  writeFileSync(
    check,
    `const { existsSync } = require("node:fs");
process.exit(existsSync("needs.txt") && !existsSync("broken.txt") ? 1 : 0);`,
  );
  const file = join(root, "factory.yaml");
  const doc = Yaml.parse(parse(readFileSync(file, "utf8")));
  const run = present(
    doc.blueprint.stages["land"]?.["x-ofs"]?.run,
    "the run of land",
  );
  // Refused by git once main is no longer at `red`, so only the first run moves it.
  run.command = `git --git-dir "${remote}" update-ref refs/heads/main ${next} ${red}; ${run.command}`;
  run.env["LAND_CHECK"] = checked ? `node "${check}"` : "";
  run.env["LAND_RECHECK"] = `node "${check}"`;
  writeFileSync(file, stringify(doc));
}

/**
 * Somebody's landing breaks main, with another change on top when `buried`: the red commit and
 * main's newest. The machine's checkout has not fetched them.
 */
function breakMain(remote: string, buried: boolean, file: string) {
  const other = copyCheckout(join(temp("other"), "work"), SEED, remote);
  const push = (path: string, text: string, message: string) => {
    commitAgain(other, { [path]: text }, message);
    return putOn(remote, other);
  };
  const red = push(file, "x\n", "Greet louder");
  return { red, tip: buried ? push("other.txt", "o\n", "Add a file") : red };
}

/** The turns of the scripted agent: a mend that an implementer writes, and its review. */
const mendingRules = (): FakeRule[] => [
  // The implementer first does what the stage `mend` tells it to, as its prompt has it.
  {
    kind: "stage",
    stage: "implement",
    reply: (turn) => {
      const [, onto] = present(
        /git merge --no-ff --no-commit ([0-9a-f]{40})/.exec(turn.prompt) ??
          undefined,
        "the merge in the implementer's prompt",
      );
      git(turn.cwd, "merge", "--no-ff", "--no-commit", present(onto, "a tip"));
      return reply.done(
        { summary: "mended it" },
        { files: { "broken.txt": "mended\n" } },
      );
    },
  },
  // The review answers both criteria the watch gives its tasks.
  {
    kind: "stage",
    stage: "review",
    reply: reply.done({
      verdict: "approved",
      criteria: ["AC1", "AC2"].map((id) => ({
        id,
        met: true,
        evidence: "scripted",
      })),
      findings: [],
    }),
  },
  ...ownFactoryRules(PR_URL, () => ({ "broken.txt": "mended\n" })),
];

/**
 * Starts the runner once before and once after the poll is due, until every task stopped.
 * `proven` is MEND_PROVEN_REVERT; `buried` puts another change on top of the red commit, which
 * adds the file `breaks`; `meanwhile` reaches main between the gate and the landing.
 */
export async function mended(
  strategy: string,
  {
    proven = "ask",
    buried = false,
    breaks = "broken.txt",
    meanwhile,
  }: {
    proven?: string;
    buried?: boolean;
    breaks?: string;
    meanwhile?: Meanwhile;
  } = {},
) {
  const home = temp("home");
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
    "ofs-runtime",
  );
  const green = refOf(remote, "refs/heads/main");
  const { red, tip } = breakMain(remote, buried, breaks);
  // The landing writes the commit as whoever the checkout names.
  appendFileSync(
    join(checkout, ".git", "config"),
    "[user]\n\tname = ofs-test\n\temail = ofs-test@example.invalid\n",
  );

  const checks = join(temp("ran"), "checks.log");
  writeFileSync(checks, "");
  const factory = mendingCopy(red, strategy, proven, checks);
  if (meanwhile) moveBeforeLanding(factory, remote, meanwhile);
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const forge = forgeOf(green, red, tip, proven === "land");
  const gh = setupShellGh(temp("gh"), home, forge);
  const drivers = fakeDrivers(mendingRules());
  let now = Date.parse("2026-12-23T10:01:00Z");
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
    runtime: { now: () => now, pollMs: 1 },
  };
  await cli(["start", "--drain"], opts);
  now = Date.parse("2026-12-23T10:02:10Z");
  const polled = await cli(["start", "--drain"], opts);
  const said = polled.out + polled.err;
  const taskId = present(
    new RegExp(`started (t-[a-z0-9]+) \\(${red}:test\\)`).exec(said)?.[1],
    `a started task in:\n${said}`,
  );
  const events = (): OfsEvent[] => {
    const store = Store.open(
      { name: "ofs-runtime", root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return readTaskLog(store, taskId);
    } finally {
      store.close();
    }
  };
  return {
    red,
    green,
    remote,
    checksRun: () => readFileSync(checks, "utf8").split("ran").length - 1,
    outputs: (stage: string) =>
      events().flatMap((e) =>
        e.type === "output.accepted" && e.stage === stage
          ? [JSON.stringify(e.payload.outputs)]
          : [],
      ),
    completed: () => events().some((e) => e.type === "task.completed"),
    stages: () =>
      events().flatMap((e) =>
        e.type === "stage.started" ? [e.stage ?? ""] : [],
      ),
    gates: () =>
      events().flatMap((e) =>
        e.type === "gate.opened" ? [e.payload.gate] : [],
      ),
    why: () => said + JSON.stringify(events().at(-1)),
    pushed: () => {
      const branch = present(
        git(remote, "for-each-ref", "--format=%(refname)", "refs/heads/ofs")
          .split("\n")
          .find((ref) => ref !== ""),
        "the task's branch on the remote",
      );
      return (format: string) =>
        git(remote, "log", "-1", `--format=${format}`, branch);
    },
    /** Cancels the task, fetches, and runs the runner again: whether it calls the work landed. */
    resolvedAfterCancel: async () => {
      const cancelled = await cli(["cancel", taskId], opts);
      expect(cancelled.code, cancelled.out + cancelled.err).toBe(0);
      git(checkout, "fetch", "-q", "origin");
      expect(git(checkout, "rev-parse", "refs/remotes/origin/main")).toBe(red);
      await cli(["start", "--drain"], opts);
      return events().some((e) => e.type === "task.resolved");
    },
    answer: async (choice: string) => {
      const gates = await cli(["gates"], opts);
      const answered = await cli(
        ["answer", gateIdFrom(gates.out), choice],
        opts,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);
    },
  };
}
