/**
 * A scratch `$OFS_HOME` for the scenarios: factories whose agent is the scripted ACP agent of the
 * tests (`test/harness/fixtures/mock-agent.ts`: a real process, no model, no network, no cost),
 * and the `ofs` command of the build, in this process or as one of its own.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stringify } from "yaml";
import { marksFile } from "./marks.mjs";
import { built, entry, root } from "./scenario.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const MOCK_AGENT = join(root, "test/harness/fixtures/mock-agent.ts");
const WITNESS = pathToFileURL(join(here, "agent-witness.mjs")).href;
export const STEP = join(here, "step.mjs");
const REPOSITORY = "example/stress-app";

function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

export function git(cwd, ...args) {
  const identity = ["user.name=ofs", "user.email=ofs@example.invalid"];
  const settings = [...identity, "commit.gpgsign=false"].flatMap((setting) => [
    "-c",
    setting,
  ]);
  const ran = spawnSync("git", [...settings, ...args], {
    cwd,
    encoding: "utf8",
  });
  if (ran.status !== 0)
    throw new Error(`git ${args.join(" ")} failed: ${ran.stderr}`);
  return ran.stdout;
}

/** The scripted agent as an adapter of the machine config. */
const adapter = (dir) => ({
  command: process.execPath,
  // The agent does not read the last word: it is there so that the process can be found.
  args: ["--import", WITNESS, MOCK_AGENT, dir],
  env: {
    MOCK_STATE_DIR: join(dir, "agent-state"),
    // A child of its own in its group, as a real agent has.
    MOCK_CHILD: "1",
    OFS_STRESS_MARKS: marksFile(dir),
  },
  capabilities: {
    loadSession: true,
    mcp: { stdio: true, http: true, sse: false },
    modelSelection: true,
    reasoningLevel: true,
    permissionRequests: true,
  },
  modelVia: { configOptions: ["model"], category: "model" },
  reasoningVia: { configOptions: ["effort"], category: "thought_level" },
  systemPrompt: "prompt",
  sessionMeta: {},
  mode: "ask",
});

/** Writes the machine config with `limits` and makes the folders. Returns the home. */
export function makeHome(dir, limits) {
  const home = join(dir, "home");
  mkdirSync(join(dir, "agent-state"), { recursive: true });
  write(
    join(home, "config.yaml"),
    stringify({
      adapters: { mock: adapter(dir) },
      roles: { implementer: { adapter: "mock", model: "mock-small" } },
      limits,
    }),
  );
  return home;
}

/** A bare repository and a clone of it, on this disk: the remote and the checkout. */
export function makeCheckout(dir) {
  const seed = join(dir, "seed");
  const checkout = join(dir, "checkout");
  write(join(seed, "README.md"), "# stress app\n");
  git(seed, "init", "-q", "-b", "main");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "seed");
  git(dir, "clone", "-q", "--bare", seed, join(dir, "remote.git"));
  git(dir, "clone", "-q", join(dir, "remote.git"), checkout);
  return checkout;
}

/** What each stage of a scenario's factory leaves in the task's workspace: its own file. */
export const WRITTEN = { implement: "implement.txt", review: "review.txt" };

const turn = (stage, hold) =>
  [
    `Do the ${stage} step.`,
    `@write ${WRITTEN[stage]} ${stage} was here`,
    ...(hold === undefined ? [] : [`@until ${hold}`]),
    `@result ${JSON.stringify({ status: "done", outputs: { summary: stage } })}`,
    "",
  ].join("\n");

const stepLine = (dir, what, ms) =>
  [process.execPath, STEP, marksFile(dir), what, String(ms)]
    .map((word) => `'${word}'`)
    .join(" ");

/**
 * A factory of three stages: an agent's turn with a check, a command, a second agent's turn.
 * With `repository` its tasks work in git worktrees and their work is committed; `rerun` says
 * that its command may be run again after a crash (docs/execution.md). With `hold` every turn
 * waits until that file is there.
 */
export function makeFactory(dir, { name, repository, rerun, ms, hold }) {
  const factory = join(dir, "factories", name);
  const [owner, repo] = REPOSITORY.split("/");
  const run = {
    shell: "sh",
    command: stepLine(dir, "command", ms),
    timeoutSeconds: 120,
  };
  if (rerun) run.rerun = true;
  const stage = (stageName, to, settings) => ({
    worker: "implementer",
    prompt: turn(stageName, hold),
    outputs: "A summary.",
    ...settings,
    to,
  });
  const checks = [
    { name: "step", run: stepLine(dir, "check", ms), timeoutSeconds: 120 },
  ];
  write(
    join(factory, "factory.yaml"),
    stringify({
      schemaVersion: "0.2.0",
      name,
      repositories: repository ? [{ owner, name: repo }] : [],
      workerDefaults: { model: "test-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "implement" },
        stages: {
          implement: stage("implement", "build", { "x-ofs": { checks } }),
          build: {
            worker: "foreman",
            prompt: "The runtime runs a command.",
            outputs: "Nothing.",
            "x-ofs": { run },
            to: "review",
          },
          review: stage("review", "end", {}),
        },
      },
    }),
  );
  for (const [worker, text] of [
    ["foreman", "workerRole: foreman"],
    ["implementer", "description: Makes the change."],
  ])
    write(
      join(factory, "workers", worker, "worker.md"),
      `---\n${text}\nx-role: implementer\n---\nYou work in a stress scenario.\n`,
    );
  return factory;
}

/**
 * A person's environment on `home`: without the marks of an agent that may run the scenario. They
 * go from this process too, which runs commands itself and is asked for them there (`ofs retry`).
 */
export async function personEnv(home, load = built) {
  const { agentMarker } = await load("runtime/agent-marker.js");
  const own = process.env;
  for (let name = agentMarker(own); name !== undefined; name = agentMarker(own))
    delete own[name];
  const env = { ...own };
  for (const name of Object.keys(env))
    if (name.startsWith("OFS_")) delete env[name];
  return { ...env, OFS_HOME: home, OFS_HUMAN_NON_INTERACTIVE: "1" };
}

/**
 * Runs commands with `runCli`, in this process. Only what a command answers, its standard output,
 * is read: a warning beside it, on standard error, is quoted when the command fails.
 */
export function commandsOf(runCli, context) {
  /** `{ code, out, err }`: the exit code and what it wrote to each stream. */
  async function run(...args) {
    let out = "";
    let err = "";
    const io = {
      stdout: (text) => {
        out += text;
      },
      stderr: (text) => {
        err += text;
      },
    };
    const code = await runCli(args, io, context);
    return { code, out, err };
  }
  /** As `run`, gives the standard output, and throws when the command does not exit 0. */
  async function must(...args) {
    const { code, out, err } = await run(...args);
    if (code !== 0)
      throw new Error(`ofs ${args.join(" ")}: ${code}\n${out}${err}`);
    return out;
  }
  return { run, must };
}

/** The `ofs` of the build on one home. */
export async function commandLine(home, cwd) {
  const env = await personEnv(home);
  const { runCli } = await built("cli/program.js");
  return {
    env,
    ...commandsOf(runCli, { env, cwd }),
    /**
     * Starts a command as a process that leads a group of its own. `ended` resolves with its exit
     * code, or the name of the signal that ended it; `out()` is what it printed so far.
     */
    start(...args) {
      const child = spawn(process.execPath, [entry, ...args], {
        env,
        cwd,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      const add = (text) => {
        out += text;
      };
      child.stdout.setEncoding("utf8").on("data", add);
      child.stderr.setEncoding("utf8").on("data", add);
      const ended = new Promise((resolve) => {
        child.on("exit", (code, signal) => resolve(code ?? signal));
      });
      return { child, ended, out: () => out };
    },
  };
}

/** Registers a factory, with the checkout of its repository when it has one. */
export async function register(ofs, factory, checkout) {
  const more =
    checkout === undefined ? [] : ["--checkout", `${REPOSITORY}=${checkout}`];
  await ofs.must("register", factory, ...more);
}

/** Queues a task and gives its id. */
export async function queue(ofs, factory, request) {
  const out = await ofs.must("run", request, "--detach", "--factory", factory);
  const task = /\bt-[a-z0-9]{6,}\b/.exec(out)?.[0];
  if (task === undefined) throw new Error(`no task in: ${out}`);
  return task;
}
