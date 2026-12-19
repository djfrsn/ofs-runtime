/**
 * The built CLI with a real ACP child process: the scripted mock agent configured as an adapter
 * in the machine config. Each command must exit with its documented code and leave stderr
 * empty (no "unsettled top-level await", no exit code 13).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { MOCK_AGENT } from "../harness/helpers.js";
import { gitIn, makeRepo, personEnv, useTemp, present } from "./helpers.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
/** A build of its own (see cli-binary.test.ts). */
const PKG = join(REPO, "node_modules", ".cache", "ofs-m5-cli-agent-test");
const OUT = join(PKG, "dist");
const temp = useTemp();

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

function bin(
  args: string[],
  home: string,
  cwd: string,
  extra: NodeJS.ProcessEnv = { OFS_HUMAN_NON_INTERACTIVE: "1" },
): Ran {
  const env = personEnv({ OFS_HOME: home, ...extra });
  const r = spawnSync(process.execPath, [join(OUT, "cli/main.js"), ...args], {
    cwd,
    encoding: "utf8",
    env,
    timeout: 60_000,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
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

function setup(implementPrompt: string, withGate: boolean): Setup {
  const home = temp("home");
  const state = temp("mock-state");
  const adapter = {
    command: process.execPath,
    args: [MOCK_AGENT],
    env: { MOCK_STATE_DIR: state, MOCK_CHILD: "1" },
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
  const factory = writeFactory(temp("factory"), implementPrompt, withGate);
  const repo = makeRepo(
    join(temp("repo"), "agent"),
    "git@github.com:acme-test/agent.git",
  );
  const registered = bin(
    ["register", factory, "--checkout", `acme-test/agent=${repo}`],
    home,
    repo,
  );
  expect(registered.stderr).toBe("");
  expect(registered.status).toBe(0);
  return { home, repo };
}

const taskIdOf = (out: string) =>
  present(/task (t-[a-z0-9]+)/.exec(out)?.[1], "a task id");

// Each test starts the built CLI and an agent child two or three times: on the Windows runner
// one such start takes 5 to 11 s, beyond the default 20 s for a test.
describe("ofs (built CLI, real ACP child process)", { timeout: 60_000 }, () => {
  beforeAll(() => {
    rmSync(PKG, { recursive: true, force: true });
    mkdirSync(PKG, { recursive: true });
    symlinkSync(join(REPO, "schemas"), join(PKG, "schemas"), "dir");
    symlinkSync(join(REPO, "package.json"), join(PKG, "package.json"));
    execFileSync(
      process.execPath,
      [
        join(REPO, "node_modules/typescript/bin/tsc"),
        "-p",
        "tsconfig.build.json",
        "--outDir",
        OUT,
      ],
      { cwd: REPO, stdio: "pipe" },
    );
  }, 120_000);

  it("a task that completes exits 0, commits the work and points at the branch", () => {
    const { home, repo } = setup(
      `Write the file.\n@write change.txt ready\n${done({ summary: "wrote change.txt" })}\n`,
      false,
    );
    const run = bin(["run", "complete it"], home, repo);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const taskId = taskIdOf(run.stdout);
    expect(run.stdout).toContain(`task ${taskId} completed`);
    expect(run.stdout).toContain(`git -C ${repo} log --oneline`);
    expect(gitIn(repo, "log", "--format=%s", `ofs/${taskId}`, "-1")).toBe(
      `ofs: implement (task ${taskId})`,
    );
  });

  it("a task that stops at a gate exits 0; the answer completes it with exit 0", () => {
    const { home, repo } = setup(
      `@write change.txt ready\n${done({ summary: "wrote change.txt" })}\n`,
      true,
    );
    const run = bin(["run", "gate it"], home, repo);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const gateId = present(
      /answer with: ofs answer (g-[a-z0-9]+)/.exec(run.stdout)?.[1],
      "the gate id",
    );
    const taskId = taskIdOf(run.stdout);
    // spawnSync gives the child a pipe, not a terminal: without the override, the human commands refuse.
    for (const args of [
      ["answer", gateId, "approve"],
      ["cancel", taskId],
      ["retry", taskId],
    ]) {
      const refused = bin(args, home, repo, {});
      expect(refused.status, args[0]).toBe(2);
      expect(refused.stderr).toContain(
        "standard input is not an interactive terminal",
      );
    }
    const inAgent = bin(["answer", gateId, "approve"], home, repo, {
      OFS_HUMAN_NON_INTERACTIVE: "1",
      CLAUDECODE: "1",
    });
    expect(inAgent.status).toBe(2);
    expect(inAgent.stderr).toContain(
      "this command runs inside a coding agent (CLAUDECODE is set)",
    );
    const answered = bin(["answer", gateId, "approve"], home, repo);
    expect(answered.stderr).toBe("");
    expect(answered.status).toBe(0);
    expect(answered.stdout).toMatch(/task t-[a-z0-9]+ completed/);
  });

  it("a task that fails exits 1", () => {
    const { home, repo } = setup(
      `Do not write the file.\n${done({ summary: "nothing" })}\n`,
      false,
    );
    const run = bin(["run", "fail it"], home, repo);
    expect(run.stderr).toBe("");
    expect(run.status).toBe(1);
    expect(run.stdout).toMatch(/task t-[a-z0-9]+ failed/);
  });

  it("a driver error exits 1 and says what state the task is in and what to do", () => {
    const { home, repo } = setup("@model-error\n", false);
    const run = bin(["run", "break it"], home, repo);
    expect(run.status).toBe(1);
    const taskId = taskIdOf(run.stdout + run.stderr);
    expect(run.stderr).toContain("model");
    expect(run.stderr).toContain(`ofs resume ${taskId}`);
    expect(run.stderr).toContain(`ofs cancel ${taskId}`);
    expect(run.stderr).toContain("harness.model");
    expect(run.stderr).not.toContain("unsettled top-level await");
    const resumed = bin(["resume", taskId], home, repo);
    expect(resumed.status).toBe(1);
    expect(resumed.stderr).not.toContain("unsettled top-level await");
  });
});
