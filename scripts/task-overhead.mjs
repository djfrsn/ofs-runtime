/**
 * Reports what the runtime itself costs per task: one task of this repository's own factory
 * (`factory/`) run with the scripted agent, whose turns take no time, so the time between the
 * task's events is the runtime's (and its commands').
 *
 *   npm run build && node scripts/task-overhead.mjs [--runs 3]
 *
 * Add --verify to exercise the real factory checks, including npm installs, on a local
 * copy of HEAD with two review kickbacks. Use a trusted checkout. This mode can access
 * the npm registry. Both modes use only a fake forge and scripted workers.
 *
 * The setup is the one of `test/runtime/own-factory.test.ts`, made here from `dist/`: a copy of
 * `factory/` whose checkpoint and delivery check each use a cheap
 * stand-in command, a local bare repository as the remote, a clone of it as the checkout, a fake
 * `gh` in front of `PATH`, and a scratch `OFS_HOME`. The task changes one document, so the
 * `ship` gate stays shut and the task ends by itself: implement, review, deliver, ship. No model,
 * no network (by default) and no sign-in are used; everything is in one temp folder, removed at the end.
 *
 * It prints the time between the task's events grouped by the step that committed them, and the
 * total with and without the checks. **It fails nothing**: a wall-clock time depends on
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
const REPOSITORY = "gigabrain-os/ofs-runtime";
const PR_URL = `https://github.com/${REPOSITORY}/pull/42`;
const verify = process.argv.includes("--verify");
const CHECKS = { implement: "checkpoint", deliver: "check" };

function stop(message) {
  throw new Error(`task-overhead: ${message}`);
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
  if (verify) {
    // Use only committed files, with no links to the caller's worktrees or remote.
    git(
      dir,
      "clone",
      "-q",
      "--no-local",
      "--single-branch",
      "--no-tags",
      root,
      seed,
    );
    git(seed, "checkout", "-q", "-B", "main");
    git(seed, "remote", "remove", "origin");
  } else {
    mkdirSync(join(seed, "docs"), { recursive: true });
    writeFileSync(join(seed, "README.md"), "# ofs-runtime\n");
    writeFileSync(join(seed, "docs", "dogfood.md"), "# Dogfood record\n");
    git(seed, "init", "-q", "-b", "main");
    git(seed, "add", "-A");
    git(seed, "commit", "-q", "-m", "seed");
  }
  git(dir, "clone", "-q", "--bare", seed, remote);
  git(dir, "clone", "-q", remote, checkout);
  return checkout;
}

/** A copy of `factory/` whose checks each only start `node`. */
function factoryCopy(dir, checkout) {
  const copy = join(dir, "factory", "ofs-runtime");
  cpSync(join(verify ? checkout : root, "factory"), copy, { recursive: true });
  if (verify) return copy;
  const file = join(copy, "factory.yaml");
  const doc = parse(readFileSync(file, "utf8"));
  for (const [stage, name] of Object.entries(CHECKS)) {
    const settings = doc.blueprint.stages[stage]["x-ofs"];
    if (settings.checks.length !== 1 || settings.checks[0].name !== name)
      stop(`factory/factory.yaml: unexpected checks of ${stage}`);
    settings.checks = [{ name, run: 'node -e "0"', timeoutSeconds: 120 }];
  }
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

/** Exercise the two visits which should cost only a checkpoint before approval. */
function verificationRules(reply) {
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: (turn) => {
        const visit = turn.meta.visit;
        if (visit > 3 || turn.meta.attempt > 1)
          throw new Error(
            "Unexpected verification failure on implementation visit " + visit,
          );
        if (visit === 1) {
          const start = Date.now();
          for (const prefix of [["--prefix", "app"], []]) {
            const r = spawnSync(
              "npm",
              ["ci", "--no-audit", "--no-fund", ...prefix],
              { cwd: turn.cwd, encoding: "utf8" },
            );
            if (r.status !== 0) throw new Error(r.stderr);
          }
          process.stdout.write(
            `  worker preparation ${Date.now() - start} ms\n`,
          );
        }
        return reply.done(
          { summary: "wrote a note" },
          { files: { "docs/note.md": `# Note ${visit}\n` } },
        );
      },
    },
    {
      kind: "stage",
      stage: "review",
      reply: (turn) =>
        turn.meta.visit < 3
          ? reply.done({
              verdict: "changes_requested",
              criteria: [{ id: "request", met: false, evidence: "scripted" }],
              findings: [
                {
                  file: "docs/note.md",
                  line: 1,
                  severity: "medium",
                  description: "Revise the note.",
                  blocks: "criterion",
                },
              ],
            })
          : reply.done({
              verdict: "approved",
              criteria: [{ id: "request", met: true, evidence: "scripted" }],
              findings: [],
            }),
    },
  ];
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
    stage("review", {
      verdict: "approved",
      criteria: [{ id: "request", met: true, evidence: "scripted" }],
      findings: [],
    }),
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
  const factory = factoryCopy(dir, checkout);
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
  const script = m.scriptTable(
    verify
      ? [...verificationRules(m.reply), ...rules(m.reply)]
      : rules(m.reply),
  );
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
  const taskId = /task (t-[a-z0-9]+)(?: ".*")? completed/.exec(out)?.[1];
  if (taskId === undefined) stop(`the task did not complete:\n${out}`);
  const store = m.Store.open(
    { name: "ofs-runtime", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    const events = store.events(taskId);
    if (events.length === 0) stop(`no event of task ${taskId} was found`);
    if (verify) {
      const checks = events.filter((e) => e.type === "check.ran");
      const stages = checks.map((e) => e.stage).join(",");
      if (
        stages !== "implement,implement,implement,deliver" ||
        checks.some((e) => !e.payload.passed)
      )
        stop(`unexpected verification sequence: ${stages}`);
    }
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
    if (event.type === "check.ran") {
      check += event.payload.durationMs;
      if (verify)
        process.stdout.write(
          `  ${event.stage} #${event.payload.visit} ${event.payload.name} ${event.payload.durationMs} ms\n`,
        );
    }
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
        verify ? "the runtime checks" : "the stand-in checks",
        runs.map((r) => r.check),
      ) +
      line("the task without checks", without),
  );
}

if (process.platform === "win32")
  stop("the fake gh is a shell script: this script does not run on Windows");
const count = Number(arg("runs", verify ? "1" : "3"));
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
