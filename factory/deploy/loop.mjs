// The loop that puts the newest release to work (docs/deploying.md). It knows no application: what puts a
// release to work, what says that it is healthy and what goes back are three commands of the team, each in
// the `COMMAND` of its stage. examples/deploy-factory holds the same file.
//
//   node loop.mjs list     the command of the poll: one item for the newest release
//   node loop.mjs take     the first stage: { "result": "deploy" | "nothing", "release", "from" }
//   node loop.mjs <step>   a stage that runs its COMMAND: { "result": "ok" | "failed", "said" }, beside
//                          what the command wrote to its outputs file itself. The command is given
//                          RELEASE, the release this is about, and FROM, the one that ran before (empty:
//                          none). `put` runs nothing, and says "nothing", when a newer release was made
//                          before it began. In the step `again`, the health check after going back, RELEASE is the
//                          version before.
//   node loop.mjs report   the last stage: writes test-output/deploy.md, and starts the repair of a
//                          release that failed. It fails when no version is known to work.
//
// A release is a tag `v1.2.3` of the remote `origin`. What runs is read from
// $OFS_HOME/deploys/<factory>.json, which `report` writes; a stage `take` with a RUNNING asks that command
// instead. What the steps said is kept in the task's scratch folder until the report.
//
// A COMMAND that exits with 75 is run again later, and its last line is what the task waits for. Any other
// code but 0 is a failure, and so is one that takes longer than its stage allows. A stage that was cut off
// is run again, so a COMMAND has to bear running twice.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const RETRY = 75;
const AUTOMATION = "deploys";
const REPORT = "test-output/deploy.md";
const VERSION = /^v(\d+)\.(\d+)\.(\d+)$/;
const STEPS = ["prepare", "put", "health", "back", "again"];
/** How long before its stage would be killed a command is: the task then still goes back. */
const SPARE_SECONDS = 15;

/** What was asked did not answer: the next run may get further. */
class Later extends Error {}

const line = (text, most = 300) => String(text).replace(/\s+/g, " ").trim().slice(0, most);
const lastLine = (text) => line(text.trimEnd().split("\n").at(-1));

const ask = (command) =>
  spawnSync(command, { shell: true, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

const numbers = (release) => VERSION.exec(release).slice(1).map(Number);

/** Below zero when `a` is the older release. */
function compare(a, b) {
  const [left, right] = [numbers(a), numbers(b)];
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

function newest() {
  const run = spawnSync("git", ["ls-remote", "--tags", "--refs", "origin", "v*"], {
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (run.status !== 0) throw new Later(`the releases could not be read: ${line(run.stderr)}`);
  return run.stdout
    .split("\n")
    .map((ref) => ref.split("refs/tags/")[1] ?? "")
    .filter((name) => VERSION.test(name))
    .toSorted(compare)
    .at(-1);
}

function read(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Whole or not at all, also when the machine stops. */
function write(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, `${JSON.stringify(value, undefined, 2)}\n`, { flush: true });
  renameSync(`${file}.part`, file);
}

const outputs = (value) => writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(value));

const notes = () => join(process.env.OFS_SCRATCH, "deploy.json");
const record = (factory) => join(process.env.OFS_HOME, "deploys", `${factory}.json`);

/** What `take` and the steps left for the stages after them. */
function noted() {
  const deploy = read(notes());
  if (deploy?.task !== process.env.OFS_TASK_ID)
    throw new Error("this stage comes after `take`, in a task the automation deploys starts");
  return deploy;
}

function list() {
  const release = newest();
  if (release === undefined) {
    process.stderr.write("the remote has no release, a tag such as v1.2.3\n");
    return;
  }
  const item = {
    key: release,
    title: `Deploy ${release}`,
    request: `The release: ${release}`,
    // A factory may refuse a request without criteria.
    criteria: [
      `Given the release ${release}, when it was put to work, then it is healthy, or the version before it works again.`,
    ],
  };
  process.stdout.write(`${JSON.stringify(item)}\n`);
}

/** The release that was made after this one, if any. */
function newerThan(release) {
  const last = newest();
  return last !== undefined && compare(last, release) > 0 ? last : undefined;
}

/** The release that runs; empty when none is known to. */
function running(factory) {
  const { RUNNING } = process.env;
  if (!RUNNING) return read(record(factory))?.release ?? "";
  const run = ask(RUNNING);
  if (run.status !== 0) throw new Error(`\`${RUNNING}\` failed: ${lastLine(run.stderr)}`);
  return run.stdout.trim();
}

function take() {
  const shown = ask(`ofs show ${process.env.OFS_TASK_ID} --json`);
  if (shown.status !== 0) throw new Error(`the task could not be read: ${line(shown.stderr)}`);
  const { trigger, factory } = JSON.parse(shown.stdout);
  if (trigger?.automation !== AUTOMATION || !VERSION.test(trigger.key))
    throw new Error(`this stage is for the tasks that the automation ${AUTOMATION} starts`);
  const release = trigger.key;
  const from = running(factory.id);
  const nothing = (reason) => outputs({ result: "nothing", release, from, reason });
  if (from !== "" && compare(release, from) <= 0) return nothing(`${from} runs already`);
  const newer = newerThan(release);
  if (newer !== undefined) return nothing(`${newer} is newer, so this one is passed over`);
  write(notes(), { task: process.env.OFS_TASK_ID, factory: factory.id, release, from, steps: {} });
  outputs({ result: "deploy", release, from });
}

/** Runs the team's command, whose output is this one's too: its exit code, and the last line it printed. */
function team(command, env) {
  const seconds = Math.max(Number(process.env.OFS_STAGE_TIMEOUT_SECONDS) - SPARE_SECONDS, 1);
  return new Promise((done) => {
    const child = spawn(command, {
      shell: true,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let said = "";
    const hear = (from, to) =>
      from.on("data", (text) => {
        to.write(text);
        said = (said + text).slice(-4000);
      });
    hear(child.stdout, process.stdout);
    hear(child.stderr, process.stderr);
    const limit = setTimeout(() => {
      child.kill("SIGKILL");
      // What it started may hold these open.
      child.stdout.destroy();
      child.stderr.destroy();
      done({ code: 1, said: `it had not ended after ${seconds} seconds` });
    }, seconds * 1000);
    const end = (code, words) => {
      clearTimeout(limit);
      done({ code, said: words || `it said nothing, and its exit code was ${code}` });
    };
    child.once("error", (error) => end(1, line(error.message)));
    child.once("close", (code) => end(code ?? 1, lastLine(said)));
  });
}

async function step(name) {
  const deploy = noted();
  const { COMMAND, OFS_STAGE, OFS_OUTPUTS_FILE } = process.env;
  if (!COMMAND) throw new Error(`the stage ${OFS_STAGE} has no COMMAND`);
  const { release, from } = deploy;
  // Installing takes time, and so does a person. Once it began it is ended, also by a later run.
  if (name === "put" && !deploy.begun) {
    const newer = newerThan(release);
    if (newer !== undefined)
      return outputs({ result: "nothing", said: `${newer} is newer, so this one is passed over` });
    deploy.begun = true;
    write(notes(), deploy);
  }
  const goesBack = name === "back" || name === "again";
  const { code, said } =
    goesBack && from === ""
      ? { code: 1, said: "no version ran before it" }
      : await team(COMMAND, { RELEASE: name === "again" ? from : release, FROM: from });
  if (code === RETRY) throw new Later(said);
  const result = code === 0 ? "ok" : "failed";
  write(notes(), { ...deploy, steps: { ...deploy.steps, [name]: { result, said } } });
  const own = readFileSync(OFS_OUTPUTS_FILE, "utf8").trim();
  outputs({ ...(own && JSON.parse(own)), result, said });
}

function repairs(factory, ticket) {
  const there = ask(`ofs tasks --factory ${factory} --ticket ${ticket} --json`);
  if (there.status !== 0) throw new Error(`the tasks could not be read: ${line(there.stderr)}`);
  return JSON.parse(there.stdout);
}

/** The one task that mends a release that failed. A second run of the report finds it by its ticket. */
function repair({ factory, release, from }, failed, now) {
  const ticket = `repair-${release}`;
  const [there] = repairs(factory, ticket);
  if (there !== undefined) return there.id;
  const criteria = join(process.env.OFS_SCRATCH, "repair.txt");
  writeFileSync(
    criteria,
    `1. Given the change is in the next release, when that is put to work, then what failed in ${release} does not fail.\n`,
  );
  const before = from || "the version before it";
  const request = [
    `Repair what failed in the release ${release}.`,
    `The task ${process.env.OFS_TASK_ID} was to put it to work in place of ${before}.`,
    failed,
    now,
    `Find the cause between ${before} and ${release}, and mend it with a test.`,
    `${release} is not tried again: the next release has the repair.`,
  ].join("\n\n");
  const named = ["--factory", factory, "--ticket", ticket, "--name", `Repair ${release}`];
  const run = spawnSync("ofs", ["run", request, "--detach", ...named, "--criteria", criteria], {
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(`the repair could not be started: ${line(run.stderr)}`);
  return repairs(factory, ticket)[0].id;
}

function page(...parts) {
  mkdirSync(dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, `${parts.join("\n\n")}\n`);
}

function report() {
  const { release, from, steps, factory, task } = noted();
  const { prepare, put, health, back, again } = steps;
  if (health?.result === "ok") {
    write(record(factory), { release, before: from, task });
    page(
      `# ${release} replaced ${from || "nothing: it is the first"}`,
      `The health check of ${release} said: ${health.said}`,
      "It did not go back.",
    );
    outputs({ result: "runs", release, from, health: health.said });
    return;
  }
  const failed = health
    ? `Its health check failed, and said: ${health.said}`
    : `It could not be put to work: ${(put ?? prepare).said}`;
  // Nothing was changed when it failed before the step that puts it to work.
  const works = put === undefined || (back?.result === "ok" && again?.result === "ok");
  const after = back?.result === "ok" ? again : back;
  const now = works
    ? `${from || "What ran before it"} ${put ? `runs again. Its health check said: ${again.said}` : "runs on: nothing was changed."}`
    : `${from || "The version before it"} does not run again: ${after?.said}`;
  const mends = repair({ factory, release, from }, failed, now);
  if (!works)
    throw new Error(
      `${release} failed, and no version is known to work. ${failed}. ${now}. The repair is ${mends}.`,
    );
  page(
    `# ${release} failed, and ${from || "what ran before it"} runs`,
    failed,
    now,
    `The repair is the task ${mends}. ${release} is not put to work again by itself.`,
  );
  outputs({ result: "went-back", release, from, failed, now, repair: mends });
}

const [what = ""] = process.argv.slice(2);
try {
  if (what === "list") list();
  else if (what === "take") take();
  else if (what === "report") report();
  else if (STEPS.includes(what)) await step(what);
  else throw new Error(`usage: node loop.mjs list | take | report | ${STEPS.join(" | ")}`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  const later = error instanceof Later && what !== "list";
  if (later) outputs({ waiting: line(error.message, 200) });
  process.exitCode = later ? RETRY : 1;
}
