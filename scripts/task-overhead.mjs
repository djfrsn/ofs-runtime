/**
 * Reports what the runtime itself costs per task: one task of this repository's own factory
 * (`factory/`) run with the scripted agent, whose turns take no time, so the time between the
 * task's events is the runtime's (and its commands').
 *
 *   npm run build && node scripts/task-overhead.mjs [--runs 3]
 *
 * The setup is the one of `test/runtime/own-factory.test.ts`, made here from `dist/`: a copy of
 * `factory/` whose two checks of `implement` (the install and `npm run check`) are one cheap
 * stand-in command, a local bare repository as the remote, a clone of it as the checkout, a fake
 * `gh` in front of `PATH`, and a scratch `OFS_HOME`. The task changes one document, so the
 * `ship` gate stays shut and the task ends by itself: implement, review, deliver, ship. No model,
 * no network and no sign-in are used; everything is in one temp folder, removed at the end.
 *
 * It prints the time between the task's events grouped by the step that committed them, and the
 * total with and without the stand-in check. **It fails nothing**: a wall-clock time depends on
 * the machine's load, so no check may rest on it (docs/quality.md). Report the numbers with the
 * load average it prints. The fake `gh` is a shell script, so this does not run on Windows.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse, stringify } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const REPOSITORY = "djfrsn/ofs-runtime";
const PR_URL = `https://github.com/${REPOSITORY}/pull/42`;
/** The name of the stand-in check, as the factory's own check is named. */
const CHECK = "check";

function stop(message) {
  process.stderr.write(`task-overhead: ${message}\n`);
  process.exit(1);
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

/** A module of the build, by its path under `dist/`. */
const built = (path) => import(pathToFileURL(join(dist, path)).href);

function git(cwd, ...args) {
  const identity = [
    "-c",
    "user.name=ofs",
    "-c",
    "user.email=ofs@example.invalid",
    "-c",
    "commit.gpgsign=false",
  ];
  const r = spawnSync("git", [...identity, ...args], { cwd, encoding: "utf8" });
  if (r.status !== 0) stop(`git ${args.join(" ")} failed: ${r.stderr}`);
}

/** A bare repository with one commit on `main`, and a clone of it: the remote and the checkout. */
function repositories(dir) {
  const seed = join(dir, "seed");
  const remote = join(dir, "ofs-runtime.git");
  const checkout = join(dir, "ofs-runtime");
  mkdirSync(join(seed, "docs"), { recursive: true });
  writeFileSync(join(seed, "README.md"), "# ofs-runtime\n");
  writeFileSync(join(seed, "docs", "dogfood.md"), "# Dogfood record\n");
  git(seed, "init", "-q", "-b", "main");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "seed");
  git(dir, "clone", "-q", "--bare", seed, remote);
  git(dir, "clone", "-q", remote, checkout);
  return checkout;
}

/** A copy of `factory/` whose `implement` checks are one command that only starts `node`. */
function factoryCopy(dir) {
  const copy = join(dir, "factory", "ofs-runtime");
  cpSync(join(root, "factory"), copy, { recursive: true });
  const file = join(copy, "factory.yaml");
  const doc = parse(readFileSync(file, "utf8"));
  const settings = doc.blueprint.stages.implement["x-ofs"];
  if (settings.checks.length !== 2)
    stop("factory/factory.yaml: implement no longer has its two checks");
  settings.checks = [{ name: CHECK, run: 'node -e "0"', timeoutSeconds: 120 }];
  writeFileSync(file, stringify(doc));
  return copy;
}

/** A `gh` that says no pull request is open and prints the URL of the one it "creates". */
function fakeGh(dir) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  const gh = join(bin, "gh");
  writeFileSync(
    gh,
    `#!/bin/sh\ncase "$1 $2" in\n  "pr list") echo "[]" ;;\n  "pr create") echo "${PR_URL}" ;;\nesac\n`,
  );
  chmodSync(gh, 0o755);
  return bin;
}

/** The scripted agent: each stage of the factory answers at once; `implement` writes one document. */
function rules(reply) {
  const stage = (name, outputs, extra) => ({
    kind: "stage",
    stage: name,
    reply: reply.done(outputs, extra),
  });
  return [
    stage(
      "implement",
      { summary: "wrote a note" },
      { files: { "docs/note.md": "# a note\n" } },
    ),
    stage("review", { verdict: "approved", findings: [] }),
    stage("deliver", {
      title: "Add a note",
      summary: "Adds docs/note.md.",
      approach: "One document.",
      keyFunctions: [],
    }),
    stage("ship", { note: `${PR_URL}\nOne document.` }),
  ];
}

/** The modules of the build this script drives. */
async function runtimeModules() {
  if (!existsSync(join(dist, "cli", "program.js")))
    stop("dist/ is missing: run `npm run build` first");
  const [program, agent, store, config, human] = await Promise.all([
    built("cli/program.js"),
    built("exec/fake-agent.js"),
    built("exec/store.js"),
    built("registry/config.js"),
    built("runtime/human.js"),
  ]);
  return { ...program, ...agent, ...store, ...config, ...human };
}

/** This process's environment without the markers of an agent session, with the scratch home. */
function personEnv(m, home, bin) {
  const env = { ...process.env };
  for (let marker = m.agentMarker(env); marker; marker = m.agentMarker(env))
    delete env[marker];
  const path = `${bin}${delimiter}${env.PATH ?? ""}`;
  return { ...env, OFS_HOME: home, PATH: path };
}

/** A role of the machine config, mapped to an adapter and a model no turn of this script reaches. */
const role = (model) => ({ adapter: "claude-code", model });

/** Runs one task to its end in a scratch folder of its own and returns its events. */
async function runTask(m, dir) {
  const home = join(dir, "home");
  mkdirSync(home, { recursive: true });
  const checkout = repositories(dir);
  const factory = factoryCopy(dir);
  const env = personEnv(m, home, fakeGh(dir));
  // The roles the factory's workers declare, mapped as docs/review.md does.
  const machine = m.readConfig({ OFS_HOME: home });
  machine.roles = {
    foreman: role("sonnet"),
    worker: role("opus"),
    reviewer: role("sonnet"),
    reporter: role("haiku"),
  };
  m.writeConfig(machine, { OFS_HOME: home });

  let text = "";
  const io = { stdout: (t) => (text += t), stderr: (t) => (text += t) };
  const script = m.scriptTable(rules(m.reply));
  const runtime = {
    pollMs: 20,
    driverFactory: (ctx) => new m.FakeAgent(script, { sessions: ctx.sessions }),
  };
  const ofs = async (args) => {
    text = "";
    const code = await m.runCli(args, io, {
      env,
      cwd: checkout,
      runtime,
      interactive: true,
    });
    if (code !== 0) stop(`ofs ${args.join(" ")} exited with ${code}:\n${text}`);
    return text;
  };
  await ofs(["register", factory, "--checkout", `${REPOSITORY}=${checkout}`]);
  const out = await ofs(["run", "Write a note."]);
  const taskId = /task (t-[a-z0-9]+) completed/.exec(out)?.[1];
  if (taskId === undefined) stop(`the task did not complete:\n${out}`);
  const store = m.Store.open(
    { name: "ofs-runtime", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    const events = store.events(taskId);
    if (events.length === 0) stop(`no event of task ${taskId} was found`);
    return events;
  } finally {
    store.close();
  }
}

/**
 * The time between the events, by the step that committed them: an event belongs to the next
 * `step.committed` at or after it, and the time before an event goes to that event's step.
 */
function measure(events) {
  const steps = new Map();
  let check = 0;
  let pending = 0;
  let previous;
  for (const event of events) {
    const at = Date.parse(event.time);
    pending += previous === undefined ? 0 : at - previous;
    previous = at;
    if (event.type === "check.ran" && event.payload.name === CHECK)
      check += event.payload.durationMs;
    if (event.type !== "step.committed") continue;
    const step = event.payload.step;
    const seen = steps.get(step) ?? { count: 0, ms: 0 };
    steps.set(step, { count: seen.count + 1, ms: seen.ms + pending });
    pending = 0;
  }
  // What follows the last step: the runner's own end.
  if (pending > 0)
    steps.set("(after the last step)", { count: 1, ms: pending });
  const first = Date.parse(events[0]?.time ?? "");
  return { steps, check, total: (previous ?? first) - first };
}

const TOTAL = "the task, first to last event";

function median(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
}

const ms = (n) => `${n.toFixed(0).padStart(6)} ms`;

function report(runs) {
  const names = [...new Set(runs.flatMap((r) => [...r.steps.keys()]))];
  const width = Math.max(...[...names, TOTAL].map((n) => n.length));
  process.stdout.write(
    `  ${"step".padEnd(width)}  times  median of the time before its commit\n`,
  );
  for (const name of names) {
    const of = runs.map((r) => r.steps.get(name) ?? { count: 0, ms: 0 });
    process.stdout.write(
      `  ${name.padEnd(width)}  ${String(of[0]?.count ?? 0).padStart(5)}  ${ms(median(of.map((s) => s.ms)))}\n`,
    );
  }
  const totals = runs.map((r) => r.total);
  const without = runs.map((r) => r.total - r.check);
  const line = (what, samples) =>
    `  ${what.padEnd(width)}  min ${ms(Math.min(...samples))}  median ${ms(median(samples))}  max ${ms(Math.max(...samples))}\n`;
  process.stdout.write(
    line(TOTAL, totals) +
      line(
        "the stand-in check",
        runs.map((r) => r.check),
      ) +
      line("the task without the check", without),
  );
}

if (process.platform === "win32")
  stop("the fake gh is a shell script: this script does not run on Windows");
const count = Number(arg("runs", "3"));
const modules = await runtimeModules();
// The real path (macOS: /private/var/...): the store of a factory is found by its folder.
const scratch = realpathSync.native(
  mkdtempSync(join(tmpdir(), "ofs-task-overhead-")),
);
try {
  process.stdout.write(
    `task-overhead: node ${process.version} on ${process.platform}, load average ${loadavg()
      .map((l) => l.toFixed(2))
      .join(
        " ",
      )}, ${count} run${count === 1 ? "" : "s"} of one task of factory/ with the scripted agent\n`,
  );
  const runs = [];
  for (let i = 0; i < count; i += 1) {
    const dir = join(scratch, `run-${i}`);
    mkdirSync(dir);
    runs.push(measure(await runTask(modules, dir)));
  }
  report(runs);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
