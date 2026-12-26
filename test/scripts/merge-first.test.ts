// @module-tag ordinary
/**
 * The programs that read what the forge and the runtime recorded: the newest tested commit, the
 * trial's numbers, and the batch of small findings (docs/delivery.md, "After the merge", "The trial"
 * and "The smaller findings"). `gh` and `ofs` are fakes; how a batch is made up is in
 * `test/factory/findings.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { jobsPath } from "../../factory/land/queue.mjs";
import { REPOSITORY } from "../../factory/land/runs.mjs";
import type { Json } from "../../src/model/types.js";
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import {
  forge,
  listed,
  type MadeRun,
  onWindows,
} from "../factory/main-forge.js";
import { parseJson, useTemp } from "../runtime/helpers.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const temp = useTemp("file");
const sha = (letter: string) => letter.repeat(40);

/** A task as `ofs tasks` lists it, with the events of its log. */
interface MadeTask {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: string;
  trigger?: Json;
  log: Json[];
}

/** Runs a script with a `gh` that says `replies` and an `ofs` that has `tasks`. */
function run(
  script: string,
  args: string[],
  replies: GhReply[],
  tasks: MadeTask[] = [],
) {
  const dir = temp("run");
  const gh = fakeGh(dir, replies);
  const bin = temp("bin");
  const data = join(bin, "tasks.json");
  writeFileSync(data, JSON.stringify(tasks));
  const fake = join(bin, "fake.cjs");
  writeFileSync(
    fake,
    `const tasks = JSON.parse(require("node:fs").readFileSync(${JSON.stringify(data)}, "utf8"));
const [what, id] = process.argv.slice(2);
if (what === "tasks") console.log(JSON.stringify(tasks.map(({ log, ...task }) => task)));
else console.log(tasks.find((task) => task.id === id).log.map((e) => JSON.stringify(e)).join("\\n"));
`,
  );
  writeFileSync(
    join(bin, "ofs"),
    `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(bin, "ofs.cmd"),
    `@"${process.execPath}" "${fake}" %*\r\n`,
  );
  const env = { ...process.env, ...gh.env };
  const path = `${bin}${delimiter}${env["PATH"] ?? ""}`;
  const ran = spawnSync(process.execPath, [join(ROOT, script), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...env, PATH: path, Path: path, OFS_HOME: join(dir, "home") },
  });
  return { code: ran.status, out: ran.stdout, err: ran.stderr };
}

describe("scripts/tested-commit.mjs", () => {
  const main: MadeRun[] = [
    // Passed over by the forge: cancelled before it began.
    { id: 10, sha: sha("f"), dropped: true },
    { id: 9, sha: sha("e"), going: true },
    { id: 8, sha: sha("d"), red: [onWindows("test/cli/greet.test.ts")] },
    { id: 7, sha: sha("c") },
    { id: 6, sha: sha("b") },
  ];

  it("AC3, AC10: prints the newest commit that passed on Linux, Windows and in the browser", () => {
    // Green, but from before the browser suite was a part of the run.
    const early = {
      match: ["api", jobsPath(REPOSITORY, 7, 1)],
      stdout: JSON.stringify({
        jobs: ["test", "test-windows"].map((name, id) => ({
          id,
          name,
          conclusion: "success",
        })),
      }),
    };
    const ran = run(
      "scripts/tested-commit.mjs",
      [],
      [early, ...forge({ main })],
    );
    expect(ran.err).toBe("");
    expect(ran).toMatchObject({ code: 0, out: `${sha("b")}\n` });
  });

  it("AC10: names none when none passed", () => {
    const ran = run(
      "scripts/tested-commit.mjs",
      [],
      forge({ main: main.slice(0, 3) }),
    );
    expect(ran).toMatchObject({ code: 1, out: "" });
    expect(ran.err).toContain("none of main's newest 100 runs is green");
  });
});

/** A time on the day of the trial, which the change landed at noon of. */
const at = (minute: number) =>
  new Date(Date.UTC(2026, 0, 5, 12, minute)).toISOString();

/** A task that landed a change after `rounds` rounds. */
const landed = (
  id: string,
  from: number,
  to: number,
  rounds: number,
  more: Partial<MadeTask> = {},
): MadeTask => ({
  id,
  createdAt: at(from),
  updatedAt: at(to),
  status: "completed",
  log: [
    { type: "task.created", time: at(from) },
    ...Array.from({ length: rounds }, () => ({
      type: "stage.started",
      stage: "implement",
      time: at(from),
    })),
    {
      type: "output.accepted",
      stage: "land",
      time: at(to),
      payload: { outputs: { result: "merged" } },
    },
    { type: "task.completed", time: at(to) },
  ],
  ...more,
});

it("AC11: scripts/merge-first-trial.mjs prints the tasks after the change beside those before", () => {
  const red = [onWindows("test/cli/greet.test.ts")];
  const runs: MadeRun[] = [
    { id: 1, sha: sha("a"), at: at(-100) },
    { id: 2, sha: sha("b"), at: at(-90), red },
    // It built nothing, so it does not show that the test passes.
    {
      id: 3,
      sha: sha("f"),
      at: at(-70),
      red: [{ job: "windows-tests (3)", step: "Run ./.github/actions/setup" }],
    },
    { id: 4, sha: sha("c"), at: at(-50) },
    { id: 5, sha: sha("d"), at: at(20), red },
    { id: 6, sha: sha("e"), at: at(30) },
  ];
  const list = (workflow: string, from: number, to: number, of: MadeRun[]) => ({
    match: [
      "api",
      `repos/${REPOSITORY}/actions/workflows/${workflow}/runs?branch=main&created=${at(from)}..${at(to)}&per_page=100&page=1`,
    ],
    stdout: JSON.stringify({ workflow_runs: of.map(listed) }),
  });
  const ran = run(
    "scripts/merge-first-trial.mjs",
    ["--since", at(0)],
    [
      list("ci.yml", -120, -20, runs.slice(0, 4)),
      list("browser.yml", -120, -20, []),
      list("ci.yml", 5, 65, runs.slice(4)),
      list("browser.yml", 5, 65, []),
      ...forge({ main: runs }),
    ],
    [
      landed("t-aaaaa1", -120, -40, 3),
      landed("t-aaaaa2", -60, -20, 2),
      // Under way when the change landed, and a repair of main: neither is counted.
      landed("t-aaaaa3", -10, 10, 9),
      landed("t-aaaaa4", 6, 60, 9, {
        trigger: { automation: "self-healing", key: "x" },
      }),
      landed("t-aaaaa5", 5, 25, 1),
      landed("t-aaaaa6", 25, 65, 2),
    ],
  );
  expect(ran.err).toBe("");
  expect(ran.out).toBe(`The change landed at ${at(0)}.

| | Before | After |
| --- | --- | --- |
| Tasks | 2 | 2 |
| Minutes a task (median) | 60 | 30 |
| Rounds a task (mean) | 2.5 | 1.5 |
| Minutes main was red | 40 of 100 (40%) | 10 of 60 (17%) |
| Failures found after a merge | 2 | 1 |
| Minutes to mend one (median) | 30 | 10 |

Failures on main before:

- ${sha("b").slice(0, 12)}: test/cli/greet.test.ts > it works: 40 minutes
- ${sha("f").slice(0, 12)}: windows-tests: Run ./.github/actions/setup: 20 minutes

Failures on main after:

- ${sha("d").slice(0, 12)}: test/cli/greet.test.ts > it works: 10 minutes
`);
});

it("AC3: factory/poll/findings.mjs lists one batch, as the automation asks for it", () => {
  const command = /^\s*run: node (poll\/findings\.mjs) (--since) (\S+)$/m.exec(
    readFileSync(
      join(ROOT, "factory/automations/small-findings/automation.md"),
      "utf8",
    ),
  );
  expect(command?.slice(1, 3)).toEqual(["poll/findings.mjs", "--since"]);
  const note = {
    severity: "low",
    file: "src/a.ts",
    line: 3,
    description: "The test proves little.",
    blocks: "none",
    category: "tests",
  };
  const task = landed("t-aaaaa1", 0, 10, 1);
  task.log.splice(1, 0, {
    type: "output.accepted",
    stage: "review",
    time: at(5),
    payload: { outputs: { verdict: "approved", findings: [note] } },
  });
  const ran = run(
    "factory/poll/findings.mjs",
    ["--since", "2026-01-01"],
    [],
    [task],
  );
  expect(ran).toMatchObject({ code: 0, err: "" });
  const item = parseJson(
    z.looseObject({ key: z.string(), request: z.string() }),
    ran.out,
  );
  expect(item.key).toBe(at(10));
  expect(item.request).toContain(
    "From task t-aaaaa1:\n\n- low, src/a.ts:3: The test proves little.",
  );
});
