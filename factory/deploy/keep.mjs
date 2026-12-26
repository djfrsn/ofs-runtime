// Keeps this machine's runner and control room, and moves them to another release when a task asks for it
// (docs/deploying.md, "This repository's own factory"). A task cannot restart the runner it runs on, so
// this process stands outside it. A person starts it, in their own terminal, in place of `ofs start`:
//
//   node factory/deploy/keep.mjs [<release>] [--port <n>]
//
// from the factory's checkout. `<release>` is needed the first time only. Ctrl-C stops the runner after its
// running steps, then the control room, then this. Both run with this process's environment but for the mark
// of a task, so the page answers gates as the person who started it.
//
// A move, in the order it is made. Each step may be made twice, so one that was cut off is made again from
// the start by the next `keep.mjs`:
//
//   1. move.json says what is moved, from where and to where.
//   2. Only when the two releases cannot run beside each other: the runner is stopped after its running
//      steps, and where the saved data changes its form a copy of it is made.
//      A change in the factory's checkout makes the move wait, before this step and after it.
//   3. The link `current` is moved. Before it the old version runs whole, after it the new one.
//   4. The files of the factory's checkout follow. What a person changed there since is copied aside first.
//   5. The control room is started and asked. Then the runner: beside the old one, which ends its steps, or
//      in its place.
//   6. When either does not come up, the same is made back to the version before.
import { spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  changeOfData,
  commitOf,
  current,
  folderOf,
  formatsOf,
  git,
  HOME,
  install,
  inTheWay,
  KEEPER,
  keeper,
  line,
  look,
  MOVE,
  moveFiles,
  ofs,
  pointAt,
  programOf,
  read,
  REQUEST,
  SAVED,
  setAside,
  statusOf,
  write,
} from "./place.mjs";

const seconds = (name, otherwise) => Number(process.env[name] ?? otherwise) * 1000;
/** How long new steps may wait for the running ones to end, before they are let go on. */
const STOP_MS = seconds("KEEP_STOP_SECONDS", 900);
/** When such a stop is tried again. */
const AGAIN_MS = seconds("KEEP_AGAIN_SECONDS", 1800);
/** How long a program of a release may take to come up. A runner may first wait for a silent one. */
const UP_MS = seconds("KEEP_UP_SECONDS", 120);
const LOOK_MS = 250;
/** How often it is looked whether the checkout is clean again, and whether a task was cancelled. */
const CHECK_MS = 5000;

const CHECKOUT = realpathSync(join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
const words = process.argv.slice(2);
const flag = words.indexOf("--port");
const port = flag === -1 ? 7419 : Number(words.splice(flag, 2)[1]);
const [first] = words;

const say = (text) => process.stdout.write(`keep: ${text}\n`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const messageOf = (error) => line(error.message);

/**
 * What a program of a release is given: this environment without the mark of a task, should a task's command
 * have started this process: what a person does on the page would count as that task's. The marks of an
 * agent's session stay: a page that an agent brought up must not answer as a person.
 */
const env = { ...process.env };
delete env.OFS_TASK_ID;

/** A program of a release that goes on: its process, and how it ended once it has. */
function begin(release, args, stdio) {
  const child = spawn(process.execPath, [programOf(release), ...args], { cwd: HOME, env, stdio });
  const run = { release, child, ended: undefined };
  child.once("error", (error) => (run.ended ??= { code: null, why: messageOf(error) }));
  child.once("close", (code, signal) => {
    run.ended ??= { code, signal, why: signal ? `ended by ${signal}` : `exit code ${code}` };
  });
  return run;
}

/** Waits until `is` gives something, or the program ended, or the time is over: why it did not. */
async function comesUp(run, is) {
  for (const until = Date.now() + UP_MS; Date.now() < until; await sleep(LOOK_MS)) {
    if (run.ended) return run.ended.why;
    try {
      if (await is()) return "";
    } catch {
      // It cannot be asked yet.
    }
  }
  return `not up after ${UP_MS / 1000} seconds`;
}

/** The runner of this home, and every one this process started: an earlier one may still end its steps. */
let runner;
const runners = [];
let room;
let ending = false;

async function closeRoom() {
  if (room === undefined) return;
  const { child } = room;
  // It serves for as long as this is open.
  child.stdin.end();
  for (let left = 5000; left > 0 && !room.ended; left -= LOOK_MS) await sleep(LOOK_MS);
  if (!room.ended) child.kill("SIGKILL");
  while (!room.ended) await sleep(LOOK_MS);
  room = undefined;
}

/** Puts the control room of a release in place of the one there is: why it does not serve. */
async function openRoom(release) {
  await closeRoom();
  const run = begin(release, ["control-room", "--port", String(port)], ["pipe", "pipe", "inherit"]);
  run.child.stdin.on("error", () => undefined);
  let said = "";
  run.child.stdout.on("data", (text) => {
    if (said.length < 4000) said += text;
  });
  room = run;
  const why = await comesUp(run, () => /^control room: \S+$/m.test(said));
  return why && `its control room did not start: ${why}`;
}

/** Makes the runner of a release the runner of this home, beside one that ends its steps: why it is not. */
async function startRunner(release) {
  const run = begin(release, ["start", "--take-over"], "inherit");
  runners.push(run);
  const why = await comesUp(run, () => {
    const { alive, pid, version } = statusOf(release);
    return alive && pid === run.child.pid && `v${version}` === release;
  });
  if (why && !run.ended) {
    run.child.kill("SIGKILL");
    while (!run.ended) await sleep(LOOK_MS);
  }
  if (!why) runner = run;
  return why && `its runner did not start: ${why}`;
}

/** Whether a runner is there: one this process started, or one that an earlier keeper left. */
function runs(release) {
  if (runners.some(({ ended }) => !ended)) return true;
  try {
    return statusOf(release).alive;
  } catch {
    // A release that cannot even say so runs nothing.
    return false;
  }
}

/**
 * Stops the runner after its running steps. No new step starts meanwhile, so when they take too long, or
 * when `gaveUp`, the same version goes on beside them, and false says that nothing was changed.
 */
async function stopRunner(release, gaveUp) {
  const stop = begin(release, ["stop"], "inherit");
  let checkAt = Date.now() + CHECK_MS;
  for (const until = Date.now() + STOP_MS; Date.now() < until && !stop.ended; await sleep(LOOK_MS)) {
    if (Date.now() < checkAt) continue;
    if (gaveUp()) break;
    checkAt = Date.now() + CHECK_MS;
  }
  // A release that is broken cannot stop anything, and may have nothing to stop.
  if (stop.ended?.code === 0 || (stop.ended && !runs(release))) {
    runner = undefined;
    return true;
  }
  if (!stop.ended) stop.child.kill("SIGKILL");
  if (!ending) await startAgain(release);
  return false;
}

async function startAgain(release) {
  const why = await startRunner(release);
  if (why) say(`${release}: ${why}`);
}

/** The state store of each factory, and of its benchmarks, as paths under the home. */
function stores() {
  const factories = join(HOME, "factories");
  if (!existsSync(factories)) return [];
  return readdirSync(factories)
    .flatMap((id) => [join("factories", id, "state.db"), join("factories", id, "bench", "state.db")])
    .filter((file) => existsSync(join(HOME, file)));
}

function flushed(file) {
  const open = openSync(file, "r+");
  fsyncSync(open);
  closeSync(open);
}

/** Copies one database as it is at this moment, also while something reads it. */
function copyStore(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  rmSync(to, { force: true });
  const db = new DatabaseSync(from, { readOnly: true, timeout: 10_000 });
  try {
    db.prepare("VACUUM INTO ?").run(to);
  } finally {
    db.close();
  }
  flushed(to);
}

/** Copies the saved data into a folder that has its name only once it is whole. */
function save(copy) {
  rmSync(`${copy}.part`, { recursive: true, force: true });
  mkdirSync(`${copy}.part`, { recursive: true });
  for (const file of stores()) copyStore(join(HOME, file), join(`${copy}.part`, file));
  rmSync(copy, { recursive: true, force: true });
  renameSync(`${copy}.part`, copy);
}

/** How many events a store holds of other tasks than the one that deploys. */
function eventsIn(file, task) {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 10_000 });
  try {
    return db.prepare("SELECT COUNT(*) AS n FROM events WHERE task_id <> ?").get(task).n;
  } finally {
    db.close();
  }
}

/** Whether work was recorded since the copy was made, which would be lost with it. */
function workSince(copy, task) {
  return stores().some((file) => {
    const saved = join(copy, file);
    return !existsSync(saved) || eventsIn(saved, task) !== eventsIn(join(HOME, file), task);
  });
}

function restore(copy) {
  for (const file of stores()) {
    const there = join(HOME, file);
    copyStore(join(copy, file), `${there}.part`);
    // What was written since is in these two; the copy has none.
    for (const more of ["-wal", "-shm"]) rmSync(`${there}${more}`, { force: true });
    renameSync(`${there}.part`, there);
  }
}

/** Puts the copy back for a version, and again when a program that began before the move changed it. */
async function restoreFor(release, copy) {
  for (let left = 5; ; left -= 1) {
    restore(copy);
    try {
      return ofs(release, "tasks", "--json");
    } catch (error) {
      if (left === 0) throw error;
      await sleep(1000);
    }
  }
}

/** Starts the version `current` names: why it does not work. */
async function startAll(release) {
  return (await openRoom(release)) || (await startRunner(release)) || (await unhealthy(release));
}

async function unhealthy(release) {
  const { healthy, said } = await look(release, port);
  return healthy ? "" : said;
}

/** Adds to a move, and to what move.json says of it. */
function note(move, more) {
  Object.assign(move, more);
  write(MOVE, { ...read(MOVE), ...more });
}

/** Whether the task that asked has ended, cancelled for one: nobody waits for its move any more. */
function gaveUp({ task, why }) {
  if (why || !task) return false;
  try {
    const { status } = JSON.parse(ofs(current(), "show", task, "--json"));
    return ["completed", "failed", "cancelled"].includes(status);
  } catch {
    return false;
  }
}

/**
 * Why a move is not to be made now, before the link was moved: `{ ended }` or `{ blocked }`. One that goes
 * back from a release that did not come up waits for nothing, and nor does one whose link was moved: what
 * runs would not be whole.
 */
function halts(move) {
  const { to, why, commits } = move;
  if (why || current() === to) return undefined;
  if (gaveUp(move)) return { ended: true };
  try {
    const blocked = inTheWay(CHECKOUT, commits.to);
    return blocked ? { blocked } : undefined;
  } catch (error) {
    return { blocked: messageOf(error) };
  }
}

/** Keeps what a person changed in the checkout since the move began, and says where. */
function keepEdits(move) {
  const folder = join(SAVED, `checkout-${stamp()}`);
  const files = setAside(CHECKOUT, move.commits, folder);
  if (files.length === 0) return;
  const kept = `The checkout held files that are of neither version (${line(files.join(", "), 80)}): they are in ${folder}`;
  note(move, { kept: [move.kept, kept].filter(Boolean).join(". ") });
  say(kept);
}

/**
 * Steps 2 to 5 of a move. `{ late }`, `{ ended }` and `{ blocked }`: nothing was changed. `{ refused }`: the
 * version before cannot be gone back to, and the newer one runs on.
 */
async function carryOut(move) {
  const { to, beside, copy, restores, task } = move;
  if (current() !== to) {
    const was = current();
    if (!beside && was !== undefined) {
      if (!(await stopRunner(was, () => gaveUp(move)))) return gaveUp(move) ? { ended: true } : { late: true };
      // Either may have come while the steps ended.
      const halt = halts(move);
      if (halt) {
        await startAgain(was);
        return halt;
      }
    }
    if (!beside) {
      await closeRoom();
      if (copy && !restores) save(copy);
      if (restores && workSince(copy, task)) {
        const refused = `${to} cannot open the saved data any more, and work was recorded since the copy ${copy} was made: ${was} runs on`;
        const bad = await startAll(was);
        return { refused: bad ? `${refused}, but ${bad}` : refused };
      }
    }
    // As it is now: while the move waited a person may have put the checkout on another commit.
    const from = git(CHECKOUT, "rev-parse", "HEAD").trim();
    note(move, { commits: { ...move.commits, from, since: Date.now() } });
    pointAt(to);
  }
  // Only now: the first command of the newer version would bring the data to its form again.
  if (restores && !move.restored) {
    await restoreFor(to, copy);
    note(move, { restored: true });
  }
  keepEdits(move);
  moveFiles(CHECKOUT, move.commits);
  // The first command that writes brings the saved data to the new form: before a task goes on with it.
  if (copy && !restores) ofs(to, "tasks", "--json");
  return { failed: await startAll(to) };
}

const attempt = async (move) => {
  try {
    return await carryOut(move);
  } catch (error) {
    return { failed: messageOf(error) };
  }
};

function tell(move) {
  const before = read(MOVE);
  write(MOVE, { ...move, at: new Date().toISOString() });
  // One that waits is looked at again and again.
  if (move.said && (move.said !== before?.said || move.id !== before.id)) say(move.said);
}

/**
 * Makes a move that move.json holds, from wherever it is, and says there what became of it. `why` is on the
 * move back from a release that did not come up.
 */
async function goOn(move) {
  const { to, from, why } = move;
  const ends = (state, said) => tell({ ...move, state, said: move.kept ? `${said}. ${move.kept}` : said });
  let halt = halts(move);
  if (halt === undefined) {
    tell({ ...move, state: "moving", said: `from ${from ?? "nothing"} to ${to}` });
    halt = await attempt(move);
  }
  const { ended, blocked, late, refused, failed } = halt;
  // Ctrl-C reaches what was coming up too, which says nothing of the release.
  if (ending && (late || failed)) return say("stopped in the middle of the move; the next start makes it again");
  if (ended) return ends("failed", `${move.task} has ended: ${to} was not put to work`);
  if (blocked) return tell({ ...move, state: "waiting", again: Date.now() + CHECK_MS, said: `${to} waits: ${blocked}` });
  if (late) {
    const again = Date.now() + AGAIN_MS;
    const said = `the running steps had not ended after ${STOP_MS / 60_000} minutes: ${from} goes on, and ${to} is tried again at ${new Date(again).toISOString()}`;
    return tell({ ...move, state: "waiting", again, said });
  }
  if (refused) return ends("failed", why ? `${why} ${refused}` : refused);
  if (why) return ends("failed", `${why} ${failed ? `${to} does not work either: ${failed}` : `${to} runs again`}`);
  if (!failed) return ends("moved", `${to} runs in place of ${from ?? "nothing"}`);
  if (from === undefined) return ends("failed", `${to} does not work: ${failed}`);
  return goOn({
    ...move,
    to: from,
    from: to,
    commits: { from: move.commits.to, to: commitOf(CHECKOUT, from), since: Date.now() },
    // Before the link was moved the new version had not touched the data, so there is nothing to put back.
    restores: move.copy !== undefined && !move.restores && current() === to,
    why: `${to} did not come up: ${failed}.`,
  });
}

/** The copy to put back when `to` has an older form of the data than `from`; undefined when there is none. */
function copyFor(to, from) {
  const last = read(MOVE);
  // The last move was there from `to`, or it was the way back, which was refused.
  const there = last?.to === from && last.from === to;
  const back = last?.restores && last.to === to && last.from === from;
  return (there || back) && existsSync(last.copy ?? "") ? last.copy : undefined;
}

/** What a request asks for as a move, or why it cannot be made. */
function plan({ id, task, release: to, change }) {
  const from = current();
  const move = { id, task, to, from };
  if (!existsSync(folderOf(to))) return { ...move, refused: `${to} is not installed` };
  // The copy that was put back holds this task as it was before the release ran, so it asks once more.
  const last = read(MOVE);
  if (last?.restores && last.state === "moved" && last.task === task && last.from === to)
    return { ...move, refused: `${to} ran already, and this task went back from it` };
  // Where the checkout is moved from is noted when it is.
  const whole = { ...move, commits: { to: commitOf(CHECKOUT, to) } };
  if (from === undefined) {
    // Nothing is known of its formats, so it is not taken over from, and the data is copied.
    const { alive, pid } = statusOf(to);
    if (alive) return { ...move, refused: `a runner is alive (process ${pid}): stop it with \`ofs stop\` first` };
    return { ...whole, beside: false, copy: copyName("first", to) };
  }
  const [has, gets] = [formatsOf(from), formatsOf(to)];
  const changes = changeOfData(has, gets);
  const beside = changes === "" && has.beside === gets.beside;
  if (changes === "") return { ...whole, beside };
  const copy = copyFor(to, from);
  if (copy !== undefined) return { ...whole, beside, copy, restores: true };
  if (changes !== change)
    return { ...move, refused: `${to} changes the saved data (${changes}), and nobody said yes to that` };
  return { ...whole, beside, copy: copyName(from, to) };
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
const copyName = (from, to) => join(SAVED, `${from}-to-${to}-${stamp()}`);

async function answer(request) {
  const { id, task, release } = request;
  if (release === current()) {
    const why = await unhealthy(release);
    // The version before stays known, and so stays on the disk (`prune`).
    const move = { id, task, to: release, from: read(MOVE)?.from };
    return tell({ ...move, state: why ? "failed" : "moved", said: why ? `${release} does not work: ${why}` : `${release} runs` });
  }
  let move;
  try {
    move = plan(request);
  } catch (error) {
    move = { id, task, to: release, from: current(), refused: messageOf(error) };
  }
  if (move.refused) return tell({ ...move, state: "failed", said: `nothing was changed: ${move.refused}` });
  await goOn(move);
}

const number = (release) =>
  release.slice(1).split(".").reduce((sum, part) => sum * 100_000 + Number(part), 0);

/** Removes the releases older than the one that runs, but for the one before it. */
function prune() {
  const now = current();
  const { to, from } = read(MOVE) ?? {};
  if (statusOf(now).handingOver.length > 0) return false;
  for (const name of readdirSync(dirname(folderOf(now))))
    if (/^v\d+\.\d+\.\d+$/.test(name) && number(name) < number(now) && name !== from && name !== to)
      rmSync(folderOf(name), { recursive: true, force: true });
  return true;
}

/** Starts again what ended without being asked to. A runner that somebody stopped stays stopped. */
async function mendWhatDied() {
  if (ending) return;
  const release = current();
  if (room?.ended) {
    say(`the control room ended (${room.ended.why}) and is started again`);
    const why = await openRoom(release);
    if (why) await sleep(5000);
  }
  if (runner?.ended === undefined) return;
  const { why, signal, code } = runner.ended;
  runner = undefined;
  if (!signal && [0, 1, 130].includes(code)) {
    say(`the runner has stopped (${why}); the control room goes on. Start a runner from its page, or this again`);
    return;
  }
  say(`the runner ended (${why}) and is started again`);
  const bad = await startRunner(release);
  if (bad) say(bad);
}

async function keepOn() {
  let tidyAt = 0;
  while (!ending) {
    const move = read(MOVE);
    const request = read(REQUEST);
    if (request !== undefined && request.id !== move?.id) {
      await answer(request);
      tidyAt = 0;
    } else if (move?.state === "waiting" && Date.now() >= move.again) {
      await goOn(move);
      tidyAt = 0;
    }
    await mendWhatDied();
    // An earlier runner may still run from its folder.
    if (Date.now() >= tidyAt) tidyAt = prune() ? Infinity : Date.now() + 60_000;
    await sleep(LOOK_MS);
  }
}

/** Brings one whole version up: what a move that was cut off was going to, or the one that ran. */
async function comeUp() {
  const move = read(MOVE);
  if (move?.state === "moving") {
    say("the last move was cut off, and is made again");
    await goOn(move);
    if (ending || (runner !== undefined && room !== undefined)) return;
  }
  const release = current();
  if (release === undefined) {
    if (first === undefined) throw new Error("no release was put to work here yet: name one, `keep.mjs v1.2.3`");
    install(CHECKOUT, first);
    await answer({ id: `first ${first} ${Date.now()}`, task: "", release: first, change: "" });
    // For a change in the checkout, which a person can take away meanwhile.
    for (let move = read(MOVE); !ending && move.state === "waiting"; move = read(MOVE)) {
      await sleep(LOOK_MS);
      if (Date.now() >= move.again) await goOn(move);
    }
    if (ending || read(MOVE).state === "moved") return;
    throw new Error(`${first} was not started`);
  }
  if (first !== undefined && first !== release)
    say(`${release} runs here, not ${first}: another one is put to work by its task`);
  const why = await startAll(release);
  if (why && !ending) throw new Error(`${release} was not started: ${why}`);
}

const other = keeper();
if (other !== undefined) {
  process.stderr.write(`error: another one (process ${other.pid}) keeps the runner of this home\n`);
  process.exit(2);
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    say("stopping after the running steps");
    ending = true;
  });
write(KEEPER, { pid: process.pid, checkout: CHECKOUT, port });
try {
  await comeUp();
  if (!ending) say(`${current()} runs`);
  await keepOn();
} catch (error) {
  process.stderr.write(`error: ${messageOf(error)}\n`);
  process.exitCode = 1;
} finally {
  if (runner && !runner.ended) runner.child.kill("SIGTERM");
  while (runners.some(({ ended }) => !ended)) await sleep(LOOK_MS);
  await closeRoom();
  rmSync(KEEPER, { force: true });
}
