/**
 * `ofs exec` and the work pool across real processes: the process boundary is what is tested
 * here (waiting on another process, a holder that is killed, signals, the exit code).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { taskOfFolder } from "../../src/cli/actions/exec.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { BESIDE } from "../helpers/beside.js";
import { parseJson, personEnv, present, useTemp } from "./helpers.js";

const { entry: main } = useBuiltCli("modules");
// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const POSIX = process.platform !== "win32";

/** Every `ofs` a test started, and every file a command of one waits for. */
const started: Ofs[] = [];
const awaited: string[] = [];

/** Whether a process is still there. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Resolves with whether `pid` was gone within `ms`. */
async function goneWithin(pid: number, ms: number): Promise<boolean> {
  for (let waited = 0; waited < ms && alive(pid); waited += 20)
    await new Promise((r) => setTimeout(r, 20));
  return !alive(pid);
}

// Whatever the tests did or failed to do, nothing it started is left: the files its commands wait
// for are written, and an `ofs` that still runs is told to end (it hands that on to its
// command) and then killed (its command's group ends itself when its `ofs exec` is gone).
afterAll(async () => {
  for (const file of awaited.splice(0)) {
    try {
      writeFileSync(file, "");
    } catch {
      // its folder is gone already
    }
  }
  for (const ofs of started.splice(0)) {
    if (!ofs.running) continue;
    ofs.signal("SIGTERM");
    if (!(await goneWithin(ofs.pid, 3000))) ofs.signal("SIGKILL");
    await ofs.gone;
  }
});

/** A running `ofs` process: what it printed on each stream, and its exit. */
class Ofs {
  out = "";
  err = "";
  readonly pid: number;
  readonly exited: Promise<number | null>;
  /** Resolves when the process itself is gone, whoever still holds its output open. */
  readonly gone: Promise<void>;
  private readonly child;

  constructor(
    args: string[],
    home: string,
    env: NodeJS.ProcessEnv = {},
    cwd = process.cwd(),
  ) {
    this.child = spawn(process.execPath, [main(), ...args], {
      cwd,
      env: personEnv({ OFS_HOME: home, ...env }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.pid = present(this.child.pid, "the pid");
    started.push(this);
    this.child.stdout.on(
      "data",
      (text: Buffer) => (this.out += text.toString()),
    );
    this.child.stderr.on(
      "data",
      (text: Buffer) => (this.err += text.toString()),
    );
    this.exited = new Promise((resolve) => this.child.on("close", resolve));
    this.gone = new Promise((resolve) =>
      this.child.on("exit", () => resolve()),
    );
  }

  get running(): boolean {
    return this.child.exitCode === null && this.child.signalCode === null;
  }

  /** Resolves once the process printed `text` on either stream; rejects when it exits without. */
  async said(text: string): Promise<void> {
    for (;;) {
      if (`${this.out}${this.err}`.includes(text)) return;
      if (!this.running)
        throw new Error(
          `exited without saying "${text}":\n${this.out}${this.err}`,
        );
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  signal(signal: NodeJS.Signals): void {
    this.child.kill(signal);
  }
}

/** A program that prints `started` and ends once `file` exists. */
function untilFile(file: string): string[] {
  awaited.push(file);
  return [
    "node",
    "-e",
    "console.log('started');const fs=require('fs');const t=setInterval(()=>{if(fs.existsSync(process.argv[1]))clearInterval(t)},10)",
    file,
  ];
}

/** The pid a command printed after `pid `. */
const pidIn = (text: string): number =>
  Number(present(/pid (\d+)/.exec(text)?.[1], "the command's pid"));

const poolSchema = z.object({
  inUse: z.number(),
  holders: z.array(
    z.object({
      label: z.string(),
      units: z.number(),
      taskId: z.string().optional(),
      factoryId: z.string().optional(),
    }),
  ),
  waiters: z.array(z.object({ label: z.string() })),
  history: z
    .array(
      z.object({
        key: z.string(),
        runs: z.number(),
        cpuMs: z.number().optional(),
        lastExitCode: z.number().optional(),
      }),
    )
    .optional(),
});

async function pool(home: string, ...flags: string[]) {
  const run = new Ofs(["pool", "--json", ...flags], home);
  expect(await run.exited).toBe(0);
  return parseJson(poolSchema, run.out);
}

describe("ofs exec", BESIDE, () => {
  it("hands on the command's output and exit code, and tells it its units", async () => {
    const home = temp("exec");
    const run = new Ofs(
      [
        "exec",
        "--weight",
        "3",
        "--",
        "node",
        "-e",
        "console.log('units ' + process.env.OFS_UNITS); process.exit(7)",
      ],
      home,
    );
    expect(await run.exited).toBe(7);
    expect(run.out).toBe("units 3\n");
    expect(run.err).toBe("");
    const measured = (await pool(home, "--history")).history ?? [];
    expect(measured).toHaveLength(1);
    expect(measured[0]).toMatchObject({ runs: 1, lastExitCode: 7 });
    expect(measured[0]?.key).toMatch(/^exec - node -e /);
    // The processor time of the tree is known where a shell can report it.
    expect(measured[0]?.cpuMs === undefined).toBe(!POSIX);
  });

  it("ends with a shell line that ends its own shell", async () => {
    const run = new Ofs(["exec", "--", "echo said&& exit 3"], temp("exec"));
    expect(await run.exited).toBe(3);
    expect(run.out.trim()).toBe("said");
  });

  it("reports a program that does not exist as a shell does", async () => {
    const run = new Ofs(["exec", "--", "no-such-program-here"], temp("exec"));
    expect(await run.exited).not.toBe(0);
  });

  it("refuses a weight that is not a number or all", async () => {
    const run = new Ofs(
      ["exec", "--weight", "many", "--", "node", "-e", "0"],
      temp("exec"),
    );
    expect(await run.exited).toBe(2);
    expect(run.err).toContain("--weight is a whole number, or all");
  });

  it("waits for a command of another process, says so once, and runs when it ends", async () => {
    const home = temp("exec");
    const release = join(home, "release");
    const first = new Ofs(
      [
        "exec",
        "--weight",
        "all",
        "--name",
        "the suite",
        "--",
        ...untilFile(release),
      ],
      home,
    );
    await first.said("started");
    const second = new Ofs(
      ["exec", "--", "node", "-e", "console.log('second ran')"],
      home,
    );
    await second.said("ofs exec: waiting for the machine's work pool");
    expect(second.err).toMatch(/\d+ of \d+ units in use: the suite, \d+\)/);
    expect(second.out).toBe("");
    const seen = await pool(home);
    expect(seen.holders).toMatchObject([{ label: "the suite" }]);
    expect(seen.inUse).toBe(seen.holders[0]?.units);
    expect(seen.waiters).toHaveLength(1);
    writeFileSync(release, "");
    expect(await first.exited).toBe(0);
    expect(await second.exited).toBe(0);
    expect(second.out).toBe("second ran\n");
    expect(second.err.match(/ofs exec: /g)).toHaveLength(2);
    expect(second.err).toMatch(/ofs exec: waited [\d.]+ s, running now/);
  });
});

describe("ofs exec when its holder or it is stopped", BESIDE, () => {
  it("takes the units of a holder that was killed", async () => {
    const home = temp("exec");
    const release = join(home, "release");
    const first = new Ofs(
      ["exec", "--weight", "all", "--", ...untilFile(release)],
      home,
    );
    await first.said("started");
    const second = new Ofs(
      ["exec", "--", "node", "-e", "console.log('second ran')"],
      home,
    );
    await second.said("waiting for the machine's work pool");
    first.signal("SIGKILL");
    await first.gone;
    expect(await second.exited).toBe(0);
    expect(second.out).toBe("second ran\n");
    // On Windows nothing ends the killed holder's command for it: it ends on this file.
    writeFileSync(release, "");
    expect((await pool(home)).holders).toEqual([]);
  });

  it.skipIf(!POSIX)(
    "ends its command when it is killed where it cannot hand the signal on",
    async () => {
      const home = temp("exec");
      const forever =
        "console.log('pid '+process.pid);setInterval(()=>{},1000)";
      const run = new Ofs(["exec", "--", "node", "-e", forever], home);
      await run.said("pid ");
      const command = pidIn(run.out);
      expect(alive(command)).toBe(true);
      run.signal("SIGKILL");
      await run.gone;
      expect(await goneWithin(command, 5000)).toBe(true);
    },
  );

  it("runs at once under a command that holds units already", async () => {
    const home = temp("exec");
    const release = join(home, "release");
    const first = new Ofs(
      ["exec", "--weight", "all", "--", ...untilFile(release)],
      home,
    );
    await first.said("started");
    const nested = new Ofs(
      [
        "exec",
        "--weight",
        "all",
        "--",
        "node",
        "-e",
        "console.log('nested ran')",
      ],
      home,
      {
        OFS_UNITS: "4",
      },
    );
    expect(await nested.exited).toBe(0);
    expect(nested.out).toBe("nested ran\n");
    expect(nested.err).toBe("");
    writeFileSync(release, "");
    expect(await first.exited).toBe(0);
  });

  it.skipIf(!POSIX)(
    "leaves the pool when it is cancelled while it waits",
    async () => {
      const home = temp("exec");
      const release = join(home, "release");
      const first = new Ofs(
        ["exec", "--weight", "all", "--", ...untilFile(release)],
        home,
      );
      await first.said("started");
      const second = new Ofs(
        ["exec", "--", "node", "-e", "console.log('second ran')"],
        home,
      );
      await second.said("waiting for the machine's work pool");
      second.signal("SIGTERM");
      expect(await second.exited).toBe(143);
      expect(second.out).toBe("");
      expect((await pool(home)).waiters).toEqual([]);
      writeFileSync(release, "");
      expect(await first.exited).toBe(0);
    },
  );

  it.skipIf(!POSIX)(
    "hands a signal on to the command and reports its end",
    async () => {
      const home = temp("exec");
      const trapped = new Ofs(
        [
          "exec",
          "--",
          "node",
          "-e",
          "process.on('SIGTERM',()=>{console.log('told');process.exit(42)});console.log('started');setInterval(()=>{},1000)",
        ],
        home,
      );
      await trapped.said("started");
      trapped.signal("SIGTERM");
      expect(await trapped.exited).toBe(42);
      expect(trapped.out).toContain("told");
      const killed = new Ofs(
        [
          "exec",
          "--",
          "node",
          "-e",
          "console.log('started');setInterval(()=>{},1000)",
        ],
        home,
      );
      await killed.said("started");
      killed.signal("SIGTERM");
      expect(await killed.exited).toBe(143);
      expect((await pool(home)).holders).toEqual([]);
    },
  );
});

describe("the task a folder belongs to", BESIDE, () => {
  it("is read from a workspace path under the home", () => {
    const home = temp("exec");
    const inside = join(
      home,
      "factories",
      "demo-1a2b",
      "workspaces",
      "t-abc123",
      "repo",
      "src",
    );
    mkdirSync(inside, { recursive: true });
    expect(existsSync(inside)).toBe(true);
    expect(taskOfFolder(inside, home)).toEqual({
      factoryId: "demo-1a2b",
      taskId: "t-abc123",
    });
    expect(taskOfFolder(join(home, "factories", "demo-1a2b"), home)).toBe(
      undefined,
    );
    expect(taskOfFolder(temp("elsewhere"), home)).toBe(undefined);
  });

  it("is all an agent's command has: it cannot name another task, as one that goes first", async () => {
    const home = temp("exec");
    const other = join(home, "factories", "demo-1a2b", "workspaces", "t-first");
    mkdirSync(other, { recursive: true });
    const named = { OFS_TASK_ID: "t-first" };
    for (const [env, taskId] of [
      [named, "t-first"],
      [{ ...named, OFS_AGENT_SESSION: "t-mine:implementer" }, undefined],
    ] as const) {
      const release = join(home, `release-${taskId}`);
      const args = ["exec", "--name", "it", "--", ...untilFile(release)];
      const run = new Ofs(args, home, env);
      await run.said("started");
      const [holder] = (await pool(home)).holders;
      expect(holder).toMatchObject({ label: "it" });
      expect(holder?.taskId).toBe(taskId);
      writeFileSync(release, "");
      expect(await run.exited).toBe(0);
    }
  });

  // Where a proof command runs is held by `test/proof/env.test.ts`.
  it("is the task's own for a proof command, which runs marked as an agent's", async () => {
    const home = temp("exec");
    const factory = join(home, "factories", "demo-1a2b");
    const checkout = join(factory, "proof", "t-mine", "c1", "head");
    mkdirSync(checkout, { recursive: true });
    mkdirSync(join(factory, "workspaces", "t-mine"), { recursive: true });
    const release = join(home, "release");
    const run = new Ofs(
      ["exec", "--name", "proof", "--", ...untilFile(release)],
      home,
      { OFS_TASK_ID: "t-mine", OFS_AGENT_SESSION: "1" },
      checkout,
    );
    await run.said("started");
    expect((await pool(home)).holders).toMatchObject([
      { label: "proof", taskId: "t-mine", factoryId: "demo-1a2b" },
    ]);
    writeFileSync(release, "");
    expect(await run.exited).toBe(0);
  });
});
