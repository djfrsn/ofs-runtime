/**
 * Helpers for the runtime and CLI tests: temporary homes, git repositories and factories, the
 * fake agent wired in through the driver factory, and an in-process CLI.
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach } from "vitest";
import type { z } from "zod";
import { addOrigin, copyRepo } from "../helpers/repo-template.js";
import type { CliOptions } from "../../src/cli/context.js";
import { runCli } from "../../src/cli/program.js";
import {
  FakeAgent,
  reply,
  scriptTable,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import { UNITS_ENV } from "../../src/exec/work.js";
import type {
  AgentDriver,
  TurnRequest,
  TurnResult,
} from "../../src/model/types.js";
import { agentMarker } from "../../src/runtime/human.js";
import type {
  DriverFactory,
  RuntimeOptions,
} from "../../src/runtime/runtime.js";

const GIT_IDENTITY = [
  "-c",
  "user.name=ofs-test",
  "-c",
  "user.email=ofs-test@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

/** What tests left open over a temporary folder, closed before any removal. */
const holders: (() => Promise<void> | void)[] = [];

/**
 * Closes what a test left open over a temporary folder (a server, a store) before any such
 * folder is removed, in whatever order the hooks of the test's files were registered: on Windows
 * a folder cannot be removed while a file in it is open.
 */
export function closeBeforeRemoval(close: () => Promise<void> | void): void {
  holders.push(close);
}

/** Closes everything given to `closeBeforeRemoval` since the last time; every removal does first. */
export async function closeHolders(): Promise<void> {
  for (const close of holders.splice(0)) await close();
}

/**
 * Temp directories removed after each test. Paths are real paths (macOS: /private/var/...).
 *
 * The removal asks again for a second or so (`maxRetries`, Node's own option for a folder that is
 * held). A test that kills a runner cannot wait for what the runner had started: on Windows the
 * kill reaches the runner alone, its agent ends by itself a moment later, and until then the
 * agent stands in a folder of the home, which cannot be removed (`EPERM`).
 *
 * A file whose tests run beside each other (`describe.concurrent`) keeps them until its end: a
 * hook after one test would remove the folders of the others.
 */
export function useTemp(
  until: "test" | "file" = "test",
): (prefix: string) => string {
  const made: string[] = [];
  const removeAll = until === "test" ? afterEach : afterAll;
  removeAll(async () => {
    await closeHolders();
    for (const dir of made.splice(0))
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
  });
  return (prefix) => {
    const dir = realpathSync.native(
      mkdtempSync(join(tmpdir(), `ofs-m5-${prefix}-`)),
    );
    made.push(dir);
    return dir;
  };
}

export function gitIn(dir: string, ...args: string[]): string {
  return execFileSync("git", [...GIT_IDENTITY, ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

/** A git repository with one commit on `main` and an `origin` remote (never fetched). */
export function makeRepo(dir: string, remote: string): string {
  copyRepo(dir, { "README.md": "# test repository\n" });
  addOrigin(dir, remote);
  return dir;
}

export interface FactoryFiles {
  name: string;
  repositories: Array<{ owner: string; name: string; codeForge?: string }>;
  /** Extra frontmatter lines for the implementer worker (e.g. hooks). */
  implementerExtra?: string;
  /** Extra top-level lines of factory.yaml (e.g. an `x-ofs` block). */
  factoryExtra?: string;
  /** Extra lines inside the `ship` gate's `x-ofs` (e.g. `answeredBy: person`). */
  shipGateXOfs?: string;
  /** The `x-ofs` lines of the stage `report` (e.g. a command in place of the foreman's turn). */
  reportXOfs?: string;
}

/**
 * Writes a small factory: foreman + implementer; `implement` (a check that `change.txt` exists)
 * with an unconditional gate `ship` (answers approve | reject), then `report`, then end.
 */
export function writeFactory(dir: string, spec: FactoryFiles): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  const repos = spec.repositories.length
    ? spec.repositories
        .map(
          (r) =>
            `  - owner: ${r.owner}\n    name: ${r.name}${r.codeForge ? `\n    codeForge: ${r.codeForge}` : ""}`,
        )
        .join("\n")
    : "  []";
  write(
    "factory.yaml",
    `schemaVersion: "0.2.0"
name: ${spec.name}
repositories:${spec.repositories.length ? "\n" : " "}${spec.repositories.length ? repos : "[]"}
workerDefaults:
  model: test-model
${spec.factoryExtra ?? ""}blueprint:
  worker: foreman
  start:
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: Make the change and write change.txt.
      outputs: A summary of the change.
      x-ofs:
        checks:
          - name: change-file
            run: test -f change.txt
        outputSchema:
          type: object
          required: [summary]
          properties:
            summary: { type: string }
      gates:
        ship:
          prompt: Ship the change?
          outputs: approve or reject
          x-ofs:
            answers: [approve, reject]
${spec.shipGateXOfs ?? ""}      to: report
    report:
      worker: foreman
      prompt: Report what was done.
      outputs: A one-line report.
${spec.reportXOfs ?? ""}      to: end
`,
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    `---\ndescription: Implements changes.\n${spec.implementerExtra ?? ""}---\nYou implement changes.\n`,
  );
  return dir;
}

/** The script of the sample factory: implement writes change.txt, report reports. */
export function sampleRules(extra: FakeRule[] = []): FakeRule[] {
  return [
    ...extra,
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: "wrote change.txt" },
        { files: { "change.txt": "ready\n" } },
      ),
    },
    {
      kind: "stage",
      stage: "report",
      reply: reply.done({ report: "shipped" }),
    },
  ];
}

/** A driver factory that builds a fake agent per factory and keeps every instance. */
/** A driver factory of fake agents, the agents it made, and every turn they were given. */
interface FakeDrivers {
  factory: DriverFactory;
  agents: FakeAgent[];
  calls: () => TurnRequest[];
}

export function fakeDrivers(rules: FakeRule[] = sampleRules()): FakeDrivers {
  const agents: FakeAgent[] = [];
  return {
    agents,
    calls: () => agents.flatMap((a) => a.calls),
    factory: (ctx) => {
      const agent = new FakeAgent(scriptTable(rules), {
        sessions: ctx.sessions,
      });
      agents.push(agent);
      return agent;
    },
  };
}

/** Wraps a driver to measure how many turns run at the same time (across every wrapped driver). */
/** Wraps drivers, and reports the most turns that ran at the same time. */
interface ConcurrencyProbe {
  wrap: (inner: AgentDriver) => AgentDriver;
  max: () => number;
}

export function concurrencyProbe(delayMs: number): ConcurrencyProbe {
  let active = 0;
  let max = 0;
  return {
    max: () => max,
    wrap: (inner) => ({
      async runTurn(request: TurnRequest): Promise<TurnResult> {
        active += 1;
        max = Math.max(max, active);
        try {
          await new Promise((r) => setTimeout(r, delayMs));
          return await inner.runTurn(request);
        } finally {
          active -= 1;
        }
      },
      close: () => inner.close(),
    }),
  };
}

export interface CliRun {
  code: number;
  out: string;
  err: string;
}

/** Runs the CLI in process with an injected home, current directory and driver factory. */
/**
 * `process.env` without the markers of an agent session or of a coding agent (the tests may run
 * inside one) and without the units of the work pool the tests themselves run on, with which an
 * `ofs exec` would not enter the pool; plus `extra`.
 */
export function personEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env[UNITS_ENV];
  for (
    let marker = agentMarker(env);
    marker !== undefined;
    marker = agentMarker(env)
  )
    delete env[marker];
  return { ...env, ...extra };
}

export async function cli(
  args: string[],
  options: {
    home: string;
    cwd?: string;
    driverFactory?: DriverFactory;
    env?: NodeJS.ProcessEnv;
    runtime?: Omit<RuntimeOptions, "env" | "cwd">;
    interactive?: boolean;
  },
): Promise<CliRun> {
  let out = "";
  let err = "";
  const env = personEnv({ ...options.env, OFS_HOME: options.home });
  const runtime: NonNullable<CliOptions["runtime"]> = {
    pollMs: 20,
    ...options.runtime,
  };
  if (options.driverFactory) runtime.driverFactory = options.driverFactory;
  const cliOptions: CliOptions = { env };
  if (options.cwd) cliOptions.cwd = options.cwd;
  cliOptions.runtime = runtime;
  // A person at a terminal, unless the test says otherwise.
  cliOptions.interactive = options.interactive ?? true;
  const code = await runCli(
    args,
    { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
    cliOptions,
  );
  return { code, out, err };
}

export function gateIdFrom(text: string): string {
  const id = /ofs answer (g-[a-z0-9]+)/.exec(text)?.[1];
  if (id === undefined) throw new Error(`no gate id in:\n${text}`);
  return id;
}

export function taskIdFrom(text: string): string {
  const id = /task (t-[a-z0-9]+)/.exec(text)?.[1];
  if (id === undefined) throw new Error(`no task id in:\n${text}`);
  return id;
}

/** A line that says `what` of the task, after its name when it has one: `task t-1 "Fix it" completed`. */
export const saysOf = (taskId: string, what: string): RegExp =>
  new RegExp(`task ${taskId}(?: ".*")? ${what.replace(/[()/.]/g, "\\$&")}`);

/** The value, for a step of a test that needs it; throws naming `what` when it is missing. */
export function present<T>(value: T | null | undefined, what: string): T {
  if (value === undefined || value === null)
    throw new Error(`the test needs ${what}, and it is missing`);
  return value;
}

/** JSON text (a command's `--json` output, a file) read with the schema of the fields a test uses. */
export function parseJson<S extends z.ZodType>(
  schema: S,
  text: string,
): z.output<S> {
  return schema.parse(JSON.parse(text));
}
