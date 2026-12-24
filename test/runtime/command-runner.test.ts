/**
 * What a stage's command gets from the runner that starts it, on a real `ofs start` of the built
 * CLI: the runner's own `ofs`, home, task and limit, and an end when the runner is killed. The
 * processes are real because the boundary between them is what is tested; no agent is started,
 * the factory's one stage is a command.
 */
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { JsonObject } from "../../src/model/types.js";
import { registerFactory } from "../../src/registry/registry.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { pidWritten } from "../helpers/pid-file.js";
import { cli, parseJson, personEnv, taskIdFrom, useTemp } from "./helpers.js";

const { entry: main } = useBuiltCli("modules");
const temp = useTemp();
const POSIX = process.platform !== "win32";

/** The process groups a test's commands lead, ended whatever the test did. */
const groups: number[] = [];
afterEach(() => {
  for (const group of groups.splice(0)) {
    try {
      process.kill(-group, "SIGKILL");
    } catch {
      // gone, as it should be
    }
  }
});

/** The search path without a folder that holds an `ofs`. */
const withoutOfs = () =>
  (process.env["PATH"] ?? "")
    .split(delimiter)
    .filter(
      (dir) =>
        !["ofs", "ofs.cmd", "ofs.exe"].some((name) =>
          existsSync(join(dir, name)),
        ),
    )
    .join(delimiter);

/** A home with one queued task of a factory whose one stage runs `run`. */
async function queued(run: JsonObject) {
  const home = temp("home");
  const dir = temp("factory");
  mkdirSync(join(dir, "workers", "foreman"), { recursive: true });
  writeFileSync(
    join(dir, "workers", "foreman", "worker.md"),
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  writeFileSync(
    join(dir, "factory.yaml"),
    `schemaVersion: "0.2.0"
name: command-runner
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: work
  stages:
    work:
      worker: foreman
      prompt: The runtime runs a command.
      outputs: Nothing.
      x-ofs:
        run: ${JSON.stringify(run)}
      to: end
`,
  );
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  const made = await cli(
    ["run", "run it", "--detach", "--factory", "command-runner"],
    { home },
  );
  expect(made.code, made.err).toBe(0);
  return { home, task: taskIdFrom(made.out) };
}

/** `node <the CLI> start …` on `home`, with no `ofs` on its path. */
function runner(home: string, ...flags: string[]) {
  const child = spawn(process.execPath, [main(), "start", ...flags], {
    env: personEnv({
      OFS_HOME: home,
      OFS_HUMAN_NON_INTERACTIVE: "1",
      PATH: withoutOfs(),
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  const heard = (text: Buffer) => {
    out += text.toString();
  };
  child.stdout.on("data", heard);
  child.stderr.on("data", heard);
  const exited = new Promise<number | null>((done) =>
    child.on("close", (code) => done(code)),
  );
  return { child, exited, out: () => out };
}

const Saw = z.object({
  home: z.string(),
  task: z.string(),
  limit: z.string(),
  pool: z.object({
    holders: z.array(
      z.object({ label: z.string(), taskId: z.string().optional() }),
    ),
  }),
});

describe("what a stage's command gets from its runner", () => {
  it("is the runner's own ofs, home, task and limit, in a folder that is not the task's", async () => {
    const elsewhere = temp("elsewhere");
    // Run by `ofs exec`: looks at the pool while it holds its units there.
    writeFileSync(
      join(elsewhere, "look.cjs"),
      `const { execSync } = require("node:child_process");
const { OFS_HOME, OFS_TASK_ID, OFS_STAGE_TIMEOUT_SECONDS } = process.env;
const pool = JSON.parse(execSync("ofs pool --json", { encoding: "utf8" }));
require("node:fs").writeFileSync("saw.json", JSON.stringify({
  home: OFS_HOME, task: OFS_TASK_ID, limit: OFS_STAGE_TIMEOUT_SECONDS, pool }));`,
    );
    const { home, task } = await queued({
      shell: POSIX ? "sh" : "cmd",
      command: `ofs --version > version.txt && ofs exec --name probe -- "${process.execPath}" look.cjs`,
      cwd: elsewhere,
      timeoutSeconds: 123,
      // Not through the pool itself, so `ofs exec` enters it.
      weight: 0,
    });

    const start = runner(home, "--drain");
    expect(await start.exited, start.out()).toBe(0);
    expect(start.out()).toContain(`${task} completed`);

    const { version } = parseJson(
      z.object({ version: z.string() }),
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    );
    expect(readFileSync(join(elsewhere, "version.txt"), "utf8").trim()).toBe(
      version,
    );
    const saw = parseJson(
      Saw,
      readFileSync(join(elsewhere, "saw.json"), "utf8"),
    );
    expect(realpathSync.native(saw.home)).toBe(realpathSync.native(home));
    expect(saw.task).toBe(task);
    expect(saw.limit).toBe("123");
    expect(saw.pool.holders).toMatchObject([{ label: "probe", taskId: task }]);
  });
});

/** Whether a process of the group is left within ten seconds: the one real wait of this file. */
async function groupGone(group: number): Promise<boolean> {
  for (const until = Date.now() + 10_000; Date.now() < until; ) {
    try {
      process.kill(-group, 0);
    } catch {
      return true;
    }
    await new Promise((next) => setTimeout(next, 20));
  }
  return false;
}

describe.skipIf(!POSIX)("a command whose runner is killed", () => {
  it("is gone with what it started, also a program that does not end when it is asked to", async () => {
    const elsewhere = temp("elsewhere");
    // Goes on when it is asked to end; the shell that started it does not, and is gone before it.
    writeFileSync(
      join(elsewhere, "stubborn.cjs"),
      `process.on("SIGTERM", () => {});
require("node:fs").writeFileSync("group", process.argv[2]);
setInterval(() => {}, 1000);`,
    );
    const { home } = await queued({
      shell: "sh",
      // The parent of the command's shell leads the command's process group.
      command: `"${process.execPath}" stubborn.cjs "$PPID" & wait`,
      cwd: elsewhere,
      weight: 0,
    });

    const start = runner(home);
    const group = await pidWritten(join(elsewhere, "group"));
    groups.push(group);
    expect(() => process.kill(-group, 0)).not.toThrow();
    start.child.kill("SIGKILL");
    await start.exited;
    expect(await groupGone(group)).toBe(true);
  });
});
