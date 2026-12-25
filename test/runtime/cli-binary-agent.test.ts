/**
 * The built CLI with a real ACP child process: the scripted mock agent configured as an adapter
 * in the machine config. Each command must exit with its documented code and leave stderr
 * empty (no "unsettled top-level await", no exit code 13). A process is started for what only a
 * process shows: its exit, its standard input, its environment. The factory is registered in this
 * process (the built `ofs register` is in `cli-binary.test.ts`). The first test runs the build as
 * it ships, the others its quick form (`built-cli.ts`).
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { MOCK_AGENT } from "../harness/helpers.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  cli,
  gitIn,
  makeRepo,
  personEnv,
  present,
  useTemp,
  saysOf,
} from "./helpers.js";

const { entry: main, modules: shipped, prepare } = useBuiltCli("quick");
const temp = useTemp("file");

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the command to its end; its standard input is a pipe that is closed at once. */
async function bin(
  args: string[],
  home: string,
  cwd: string,
  extra: NodeJS.ProcessEnv = { OFS_HUMAN_NON_INTERACTIVE: "1" },
  entry = main(),
): Promise<Ran> {
  const env = personEnv({ OFS_HOME: home, ...extra });
  const child = spawn(process.execPath, [entry, ...args], {
    cwd,
    env,
    timeout: 60_000,
  });
  child.stdin.end();
  const ran: Ran = { status: null, stdout: "", stderr: "" };
  for (const name of ["stdout", "stderr"] as const)
    child[name].setEncoding("utf8").on("data", (text: string) => {
      ran[name] += text;
    });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve({ ...ran, status }));
  });
}

const done = (outputs: Record<string, unknown>) =>
  `@result ${JSON.stringify({ status: "done", outputs })}`;

/** A factory whose stage prompts script the mock agent. */
function writeFactory(
  dir: string,
  implementPrompt: string,
  withGate: boolean,
): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  const implement: Record<string, unknown> = {
    worker: "implementer",
    prompt: implementPrompt,
    outputs: "A summary.",
    "x-ofs": {
      maxAttempts: 1,
      checks: [{ name: "change-file", run: "test -f change.txt" }],
    },
    to: "report",
  };
  if (withGate)
    implement["gates"] = {
      ship: {
        prompt: "Ship it?",
        outputs: "approve or reject",
        "x-ofs": { answers: ["approve", "reject"] },
      },
    };
  const factory = {
    schemaVersion: "0.2.0",
    name: "agent-factory",
    repositories: [{ owner: "acme-test", name: "agent" }],
    workerDefaults: { harness: { type: "mock", model: "mock-small" } },
    blueprint: {
      worker: "foreman",
      start: { to: "implement" },
      stages: {
        implement,
        report: {
          worker: "foreman",
          prompt: `Report.\n${done({ report: "ok" })}\n`,
          outputs: "A report.",
          to: "end",
        },
      },
    },
  };
  write("factory.yaml", stringify(factory));
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  );
  return dir;
}

/** An OFS home with the factory registered, and the repository it drives. */
interface Setup {
  home: string;
  repo: string;
}

async function setup(
  implementPrompt: string,
  options: { gate?: boolean; child?: boolean } = {},
): Promise<Setup> {
  const home = temp("home");
  const state = temp("mock-state");
  const adapter = {
    command: process.execPath,
    args: [MOCK_AGENT],
    // The runtime gives what an agent leaves running half a second to end, so only the tests of
    // how a run exits have an agent that leaves a child, as Claude's adapter does.
    env: {
      MOCK_STATE_DIR: state,
      ...(options.child === true && { MOCK_CHILD: "1" }),
    },
    capabilities: {
      loadSession: true,
      mcp: { stdio: true, http: true, sse: false },
      modelSelection: true,
      reasoningLevel: true,
      permissionRequests: true,
      hooks: [],
    },
    modelVia: { configOptions: ["model"], category: "model" },
    reasoningVia: { configOptions: ["effort"], category: "thought_level" },
    systemPrompt: "prompt",
    sessionMeta: {},
    mode: "ask",
  };
  writeFileSync(
    join(home, "config.yaml"),
    stringify({ adapters: { mock: adapter } }),
  );
  const factory = writeFactory(
    temp("factory"),
    implementPrompt,
    options.gate === true,
  );
  const repo = makeRepo(
    join(temp("repo"), "agent"),
    "git@github.com:acme-test/agent.git",
  );
  const registered = await prepare(personEnv({ OFS_HOME: home }), [
    "register",
    factory,
    "--checkout",
    `acme-test/agent=${repo}`,
  ]);
  expect(registered.err).toBe("");
  expect(registered.code).toBe(0);
  return { home, repo };
}

const taskIdOf = (out: string) =>
  present(/task (t-[a-z0-9]+)/.exec(out)?.[1], "a task id");

// Each test starts the built CLI and an agent child once or twice: on the Windows runner one such
// start takes 5 to 11 s, beyond the default 20 s for a test. There they run one after another, since
// several at once would take each start longer.
describe("ofs (built CLI, real ACP child process)", {
  timeout: 60_000,
  concurrent: process.platform !== "win32",
}, () => {
  it("a task that completes exits 0, commits the work and points at the branch", async () => {
    const { home, repo } = await setup(
      `Write the file.\n@write change.txt ready\n${done({ summary: "wrote change.txt" })}\n`,
      { child: true },
    );
    const run = await bin(
      ["run", "complete it"],
      home,
      repo,
      undefined,
      shipped(),
    );
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const taskId = taskIdOf(run.stdout);
    expect(run.stdout).toMatch(saysOf(taskId, "completed"));
    expect(run.stdout).toContain(`git -C ${repo} log --oneline`);
    expect(gitIn(repo, "log", "--format=%s", `ofs/${taskId}`, "-1")).toBe(
      `ofs: implement (task ${taskId})`,
    );
  });

  it("a task that stops at a gate exits 0; the answer completes it with exit 0", async () => {
    const { home, repo } = await setup(
      `@write change.txt ready\n${done({ summary: "wrote change.txt" })}\n`,
      { gate: true },
    );
    const run = await bin(["run", "gate it"], home, repo);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const gateId = present(
      /answer with: ofs answer (g-[a-z0-9]+)/.exec(run.stdout)?.[1],
      "the gate id",
    );
    const taskId = taskIdOf(run.stdout);
    // `bin` gives the child a pipe, not a terminal: without the override, the human commands
    // refuse. That a process finds out by itself is shown once; the others are told.
    const noTerminal = "standard input is not an interactive terminal";
    const piped = await bin(["answer", gateId, "approve"], home, repo, {});
    expect(piped.status).toBe(2);
    expect(piped.stderr).toContain(noTerminal);
    for (const command of ["cancel", "retry"]) {
      const refused = await cli([command, taskId], {
        home,
        interactive: false,
      });
      expect(refused.code, command).toBe(2);
      expect(refused.err).toContain(noTerminal);
    }
    const inAgent = await cli(["answer", gateId, "approve"], {
      home,
      interactive: false,
      env: { OFS_HUMAN_NON_INTERACTIVE: "1", CLAUDECODE: "1" },
    });
    expect(inAgent.code).toBe(2);
    expect(inAgent.err).toContain(
      "this command runs inside a coding agent (CLAUDECODE is set)",
    );
    const answered = await bin(["answer", gateId, "approve"], home, repo);
    expect(answered.stderr).toBe("");
    expect(answered.status).toBe(0);
    expect(answered.stdout).toMatch(/task t-[a-z0-9]+ ".+" completed/);
  });

  it("a line of the home's env file is in the environment the agent's process starts with", async () => {
    const { home, repo } = await setup(`${done({ summary: "nothing" })}\n`);
    const signedIn = await bin(["doctor"], home, repo);
    expect(signedIn.stdout).toMatch(/ok\s+sign-in mock/);
    // The mock agent refuses a session when it finds this variable: only the file holds it.
    writeFileSync(join(home, ".env"), "MOCK_AUTH=required\n");
    const signedOut = await bin(["doctor"], home, repo);
    expect(signedOut.stdout).toMatch(/fail\s+sign-in mock/);
    expect(signedOut.status).toBe(1);
  });

  it("a task that fails exits 1", async () => {
    const { home, repo } = await setup(
      `Do not write the file.\n${done({ summary: "nothing" })}\n`,
    );
    const run = await bin(["run", "fail it"], home, repo);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(1);
    expect(run.stdout).toMatch(/task t-[a-z0-9]+ "fail it" failed/);
  });

  it("a driver error exits 1 and says what state the task is in and what to do", async () => {
    const { home, repo } = await setup("@model-error\n", { child: true });
    const run = await bin(["run", "break it"], home, repo);
    expect(run.status).toBe(1);
    const taskId = taskIdOf(run.stdout + run.stderr);
    expect(run.stderr).toContain("model");
    expect(run.stderr).toContain(`ofs resume ${taskId}`);
    expect(run.stderr).toContain(`ofs cancel ${taskId}`);
    expect(run.stderr).toContain("harness.model");
    expect(run.stderr).not.toContain("unsettled top-level await");
    const resumed = await bin(["resume", taskId], home, repo);
    expect(resumed.status).toBe(1);
    expect(resumed.stderr).not.toContain("unsettled top-level await");
  });
});
