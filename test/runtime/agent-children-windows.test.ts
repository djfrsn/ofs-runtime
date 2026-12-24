/**
 * What an agent started ends with its runner on Windows too, and nothing else does
 * (D-agent-children-2). The processes are real, and so is the watch, which the machine's own
 * compiler builds: those tests run on Windows only. What is said where there is no watch is
 * tested on every system.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  compile,
  WATCH_SOURCE,
  watchOnWindows,
  watchProgram,
} from "../../src/harness/agent-watch-windows.js";
import { startAgent } from "../../src/harness/agent-watch.js";
import { alive, MOCK_AGENT } from "../harness/helpers.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { personEnv, present, useTemp } from "./helpers.js";

const run = promisify(execFile);
const temp = useTemp();

/** Processes a test started or caused, killed whatever the test did. */
const started: number[] = [];
afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // gone, as it should be
    }
  }
});

/** How long the end of an agent's processes may take, and how long a machine may take to start them. */
const GONE = { timeout: 10_000, interval: 20 };
const BEGUN = { timeout: 60_000, interval: 20 };

/** The process ids in `file`, one a line; none while it is not there. */
const pidsIn = (file: string): number[] =>
  existsSync(file)
    ? readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number)
    : [];

/** A process that is nobody's agent and whose parent has ended, with the id of that parent. */
async function stranger(): Promise<{ pid: number; parent: number }> {
  const code = `const child = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], { stdio: "ignore", detached: true });
child.unref();
console.log(process.pid + "\\n" + child.pid);`;
  const { stdout } = await run(process.execPath, ["-e", code]);
  const [parent, pid] = stdout.split("\n").map(Number);
  const one = {
    parent: present(parent, "the parent's pid"),
    pid: present(pid, "the pid"),
  };
  started.push(one.pid);
  expect([alive(one.parent), alive(one.pid)]).toEqual([false, true]);
  return one;
}

/** The scripted agent, set up to start a child, and a detached one that has a child of its own. */
function agentWithTree() {
  const file = join(temp("files"), "tree");
  return {
    start: {
      command: process.execPath,
      args: [MOCK_AGENT],
      env: { MOCK_CHILD: `tree:${file}` },
      cwd: temp("cwd"),
    },
    /** The agent and its three processes, once all of them run. */
    tree: async (): Promise<number[]> => {
      await vi.waitUntil(() => pidsIn(file).length === 4, BEGUN);
      const pids = pidsIn(file);
      started.push(...pids);
      expect(pids.filter(alive)).toEqual(pids);
      return pids;
    },
  };
}

describe.runIf(process.platform === "win32")("the watch on Windows", () => {
  const built = useBuiltCli("modules");

  it("ends the agent, its child and a detached one with a child when the runner is killed, and no stranger", async () => {
    const other = await stranger();
    const { start, tree } = agentWithTree();
    const answer = join(temp("files"), "held");
    const module = join(
      dirname(built.modules()),
      "..",
      "harness",
      "agent-watch.js",
    );
    // The runner: a process that starts an agent as `ofs start` does, and tells when it is watched.
    const code = `const { startAgent } = await import(${JSON.stringify(pathToFileURL(module).href)});
const { held } = startAgent(${JSON.stringify(start)});
const { writeFileSync } = await import("node:fs");
writeFileSync(${JSON.stringify(answer)}, (await held) ? "1\\n" : "0\\n");`;
    const runner = spawn(
      process.execPath,
      ["--input-type=module", "-e", code],
      { env: personEnv(), stdio: ["ignore", "ignore", "inherit"] },
    );
    const pid = present(runner.pid, "the pid");
    started.push(pid);
    const agents = await tree();
    await vi.waitUntil(() => pidsIn(answer).length === 1, BEGUN);
    expect(pidsIn(answer)).toEqual([1]);

    process.kill(pid, "SIGKILL");
    await vi.waitUntil(() => !agents.some(alive), GONE);
    expect(alive(other.pid)).toBe(true);
  });

  it("ends what an agent that exits leaves running, and no stranger", async () => {
    const other = await stranger();
    const { start, tree } = agentWithTree();
    const { child, held, cleared } = startAgent(start);
    const agents = await tree();
    expect(await held).toBe(true);

    child.stdin.end();
    await cleared;
    await vi.waitUntil(() => !agents.some(alive), GONE);
    expect(alive(other.pid)).toBe(true);
  });

  // Windows cannot be told to give an id out again. So the watch's own code is told that the agent
  // has the id of a process that has ended: to it, that is what a reused id is.
  it("spares a process whose parent id is one of the agent's by now, but which is older than the agent", async () => {
    const older = await stranger();
    const { start, tree } = agentWithTree();
    const agent = spawn(start.command, start.args, {
      env: start.env,
      cwd: start.cwd,
      stdio: ["pipe", "ignore", "ignore"],
    });
    const agents = await tree();
    // The same but for its age: it shows that the parent's id is looked at.
    const younger = await stranger();

    const folder = temp("build");
    const told = `using System;
static class Told {
  static void Main(string[] args) {
    var watch = new AgentWatch();
    foreach (string id in args) watch.Hold(UInt32.Parse(id), AgentWatch.Open(UInt32.Parse(args[0])));
    watch.Sweep();
    watch.End();
  }
}`;
    const sources = new Map([
      ["watch.cs", WATCH_SOURCE],
      ["told.cs", told],
    ]);
    const program = await compile(folder, sources, process.env, ["/main:Told"]);
    const ids = [present(agent.pid, "the pid"), older.parent, younger.parent];
    await run(program, ids.map(String));

    await vi.waitUntil(() => ![...agents, younger.pid].some(alive), GONE);
    expect(alive(older.pid)).toBe(true);
  });
});

describe("an agent on a Windows machine that cannot watch it", () => {
  /** An agent that runs until its input ends, and what is said about the watch on it. */
  async function unwatched(env: NodeJS.ProcessEnv) {
    const child = spawn(process.execPath, ["-e", "process.stdin.resume()"], {
      stdio: ["pipe", "ignore", "ignore"],
    });
    const pid = present(child.pid, "the pid");
    started.push(pid);
    const lines: string[] = [];
    const say = (line: string) => void lines.push(line);
    const { held, cleared } = watchOnWindows(child, pid, { env, say });
    expect(await held).toBe(false);
    expect(alive(pid)).toBe(true);
    child.stdin.end();
    await cleared;
    expect(child.exitCode).toBe(0);
    return lines;
  }
  const NOTHING =
    "ofs: nothing watches the agents of this process: if it is killed, what they started goes on running (docs/harness.md): ";

  it("runs all the same where the compiler is missing, and a line says so", async () => {
    const empty = temp("system");
    const env = { LOCALAPPDATA: temp("local"), SystemRoot: empty };
    expect(await unwatched(env)).toEqual([
      `${NOTHING}there is no .NET Framework 4 compiler in ${join(empty, "Microsoft.NET")}`,
    ]);
  });

  it("runs all the same where the watch may not be started, and a line says so", async () => {
    const env = { LOCALAPPDATA: temp("local") };
    const program = watchProgram(env);
    mkdirSync(dirname(program), { recursive: true });
    writeFileSync(program, "not a program");
    const lines = await unwatched(env);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`${NOTHING}spawn`);
  });
});
