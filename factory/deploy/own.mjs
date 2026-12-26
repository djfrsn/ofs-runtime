// What this repository's factory runs to put a release of the runtime itself to work: the commands of the
// loop (loop.mjs) for the runner, the control room and the `ofs` of this machine (docs/deploying.md,
// "This repository's own factory"). Another factory writes its own in their place.
//
//   node own.mjs running   prints the release that runs
//   node own.mjs prepare   installs RELEASE beside the one that runs, and says by its own code whether it
//                          changes the form of the saved data: { "data": "same" | "changes", "change" }
//   node own.mjs asks      shows CHANGE, before a person says yes or no to it
//   node own.mjs put       asks the process outside the runner (keep.mjs) to put RELEASE to work. CHANGE
//                          is the change of the saved data a person said yes to
//   node own.mjs health    exit code 0 when RELEASE runs, and its control room answers
//   node own.mjs back      asks for FROM again
//
// `put` and `back` exit with 75 until the move is over: they run on the runner that is replaced, and the
// next run of the same stage is on the new one. Each can be run twice: a request has the name of its task
// and stage, and is answered once.
import { writeFileSync } from "node:fs";
import {
  changeOfData,
  commitOf,
  current,
  formatsOf,
  install,
  inTheWay,
  keeper,
  line,
  look,
  MOVE,
  read,
  REQUEST,
  statusOf,
  write,
} from "./place.mjs";

const { RELEASE, FROM, CHANGE = "", OFS_TASK_ID, OFS_STAGE, OFS_OUTPUTS_FILE } = process.env;
const HEALTHY_MS = 60_000;

const say = (text) => process.stdout.write(`${text}\n`);

function wait(text) {
  say(text);
  process.exitCode = 75;
}

function prepare() {
  install(process.cwd(), RELEASE);
  const runs = current();
  const change = runs === undefined ? "" : changeOfData(formatsOf(runs), formatsOf(RELEASE));
  writeFileSync(OFS_OUTPUTS_FILE, JSON.stringify({ data: change ? "changes" : "same", change }));
  say(
    change
      ? `${RELEASE} is installed, and changes the saved data: ${change}`
      : `${RELEASE} is installed, and leaves the saved data as it is`,
  );
}

function asks() {
  writeFileSync(OFS_OUTPUTS_FILE, JSON.stringify({ change: CHANGE }));
  say(CHANGE);
}

const count = (steps) => `${steps} running step${steps === 1 ? "" : "s"}`;

/** What the task waits for, as its page shows it. */
function whyItWaits(release) {
  const runs = current();
  const [has, gets] = [formatsOf(runs), formatsOf(release)];
  const beside = changeOfData(has, gets) === "" && has.beside === gets.beside;
  const { running, handingOver } = statusOf(runs);
  // This one is a step of the runner too, and ends now.
  const steps = Math.max(running - 1, 0) + handingOver.reduce((sum, old) => sum + old.steps, 0);
  return beside
    ? `${release} takes over from ${runs}: it takes every new step, and ${count(steps)} of ${runs} end meanwhile`
    : `restart on ${release}: no new step starts until ${count(steps)} of ${runs} ended, because the two cannot run side by side`;
}

function ask(release) {
  const id = `${OFS_TASK_ID}/${OFS_STAGE}`;
  const move = read(MOVE);
  if (move?.id === id) {
    if (move.state === "moved") return say(move.said);
    if (move.state === "failed") {
      say(move.said);
      process.exitCode = 1;
      return;
    }
    return wait(move.state === "waiting" ? move.said : whyItWaits(release));
  }
  const keeps = keeper();
  if (keeps === undefined)
    return wait("nobody can restart the runner: start `node factory/deploy/keep.mjs` in its place (docs/deploying.md)");
  if (read(REQUEST)?.id !== id) {
    const blocked = inTheWay(keeps.checkout, commitOf(keeps.checkout, release));
    if (blocked) return wait(blocked);
  }
  // Read before the request is made: the runner may be asked to stop at once.
  const why = whyItWaits(release);
  write(REQUEST, { id, task: OFS_TASK_ID, release, change: CHANGE });
  wait(why);
}

async function health() {
  const { port } = keeper() ?? {};
  if (port === undefined) throw new Error("the process that keeps the runner is gone (docs/deploying.md)");
  for (const until = Date.now() + HEALTHY_MS; ; await new Promise((done) => setTimeout(done, 1000))) {
    const { healthy, said } = await look(RELEASE, port);
    if (healthy) return say(said);
    if (Date.now() >= until) throw new Error(said);
  }
}

const commands = {
  running: () => say(current() ?? ""),
  prepare,
  asks,
  put: () => ask(RELEASE),
  health,
  back: () => ask(FROM),
};
try {
  const command = commands[process.argv[2]];
  if (command === undefined) throw new Error(`usage: node own.mjs ${Object.keys(commands).join(" | ")}`);
  await command();
} catch (error) {
  process.stderr.write(`${line(error.message)}\n`);
  process.exitCode = 1;
}
