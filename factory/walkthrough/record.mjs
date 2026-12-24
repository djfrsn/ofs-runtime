// Records the walkthrough of a changed page and writes it as one HTML document: the command of the
// stage `walkthrough` (docs/delivery.md, "The walkthrough of a page"). The steps are those the
// implementer gave in its result; the pages are those of the task's commit, built here, and served
// as the browser tests serve them.
//
// It never holds a change up: it ends with 0 whatever is missing, keeps itself to its time, and
// says what is missing in the document, or, when there is nothing to put in one, on standard
// output and in its outputs:
//
//   { "recorded": true | false, "missing": [...], "seconds": 31, "bytes": 812345, "commit": "...",
//     "times": { "build", "serve", "pictures", "stills", "encode" } }     the largest parts, in seconds
//
// It writes nothing but the outputs, the built page in `dist/app/page` and `test-output/`, which git
// ignores, and starts from nothing each time: a second run and a run after a stop do the same again.
//
// Environment: OFS_TASK_ID, OFS_TASK_BASE and OFS_OUTPUTS_FILE, which the runtime sets, and
// OFS_UI_BROWSER as for the browser tests (default: the installed Chrome).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { documentOf } from "./document.mjs";
import { newestWalkthrough } from "./steps.mjs";

const WORK = resolve("test-output/walkthrough");
const DOCUMENT = resolve("test-output/walkthrough.html");
/** Seconds: a build of the pages, taking the pictures, and what follows. With the stage's own
 *  `timeoutSeconds` above all of them together. */
const BUILD = 90;
const PICTURES = 420;
const ENCODE = 240;
/** Bytes of the recording and the stills together, before they are written as text, a third more:
 *  six recordings of one task then fit in the 8 MiB the runtime keeps of its documents. */
const ROOM = 1_000_000;

/** Runs a program to its end; throws with the last line it wrote when it fails. */
function run(command, args, seconds, options = {}) {
  const ran = spawnSync(command, args, {
    encoding: "utf8",
    timeout: seconds * 1000,
    killSignal: "SIGKILL",
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
  if (ran.status === 0) return ran.stdout;
  const said = `${ran.stdout ?? ""}\n${ran.stderr ?? ""}`.trim().split("\n").at(-1);
  throw new Error(ran.error?.message ?? (said || `it ended with ${ran.status ?? ran.signal}`));
}

const git = (args, options) => run("git", args, 60, options).trim();
const build = (cwd) => run(process.execPath, ["scripts/build-app.mjs"], BUILD, { cwd });

/** The files of `base` in a folder of their own, with its page built from the packages here. */
function treeBefore(base) {
  if (!base) throw new Error("the task's log holds no commit it was cut from");
  const tree = join(WORK, "before");
  mkdirSync(tree, { recursive: true });
  const env = { ...process.env, GIT_INDEX_FILE: join(WORK, "index") };
  git(["read-tree", base], { env });
  git(["checkout-index", "-a", `--prefix=${tree}/`], { env });
  // Without them the build would install them: nothing is.
  const packages = resolve("app/node_modules");
  if (!existsSync(join(packages, "vite/package.json")))
    throw new Error("the packages of app/ are not installed");
  symlinkSync(packages, join(tree, "app/node_modules"), "junction");
  build(tree);
  return tree;
}

/** The folders of this machine that a program's words may name, the inner ones first. */
const PLACES = [
  [process.cwd(), "."],
  [process.execPath, "node"],
  [homedir(), "~"],
].filter(([path]) => path !== dirname(path));

/** Words without those folders: the document goes with the pull request. */
const withoutPlaces = (text) =>
  PLACES.reduce((said, [path, name]) => said.replaceAll(path, () => name), text);

/** What `make` gives, or a note that begins with `what`. */
function attempt(what, notes, make) {
  try {
    return make();
  } catch (error) {
    notes.push(`${what}: ${error.message}`);
  }
}

/** Plays the steps and makes the recording; gives what `play.spec.mjs` wrote. */
function play(walkthrough, base, notes, times) {
  const began = Date.now();
  mkdirSync(WORK, { recursive: true });
  if (!existsSync("app/node_modules/vite/package.json"))
    throw new Error("the packages of app/ are not installed");
  build(process.cwd());
  const before = attempt("The pages before the change could not be built", notes, () =>
    treeBefore(base),
  );
  times.build = Math.round((Date.now() - began) / 100) / 10;
  const plan = {
    ...walkthrough,
    before,
    room: ROOM,
    ends: Date.now() + PICTURES * 1000,
    toEncode: ENCODE * 1000,
  };
  writeFileSync(join(WORK, "plan.json"), JSON.stringify(plan));
  run(
    process.execPath,
    ["node_modules/vitest/vitest.mjs", "run", "--config", "factory/walkthrough/play.config.mjs"],
    PICTURES + ENCODE + 30,
    { env: { ...process.env, WALKTHROUGH_WORK: WORK } },
  );
  return JSON.parse(readFileSync(join(WORK, "played.json"), "utf8"));
}

/** Writes the document, and gives the outputs. */
function record(env) {
  // One an earlier visit made is of another commit.
  rmSync(DOCUMENT, { force: true });
  rmSync(WORK, { recursive: true, force: true });
  const commit = git(["rev-parse", "HEAD"]);
  // On Windows the runtime's `ofs` is a `.cmd`, which only a shell starts.
  const shell = process.platform === "win32";
  const log = run("ofs", ["log", env.OFS_TASK_ID ?? "", "--json"], 60, { shell });
  const walkthrough = newestWalkthrough(
    log.split("\n").flatMap((line) => (line.trim() === "" ? [] : [JSON.parse(line)])),
  );
  if (walkthrough === undefined)
    return { recorded: false, missing: ["the implementer gave no walkthrough with steps"], commit };

  const notes = [...walkthrough.notes];
  const times = {};
  const played = attempt("The walkthrough could not be recorded", notes, () =>
    play(walkthrough, env.OFS_TASK_BASE, notes, times),
  );
  const told = {
    kind: walkthrough.kind,
    ...played,
    steps: (played?.steps ?? walkthrough.steps).map((step) =>
      step.missing === undefined ? step : { ...step, missing: withoutPlaces(step.missing) },
    ),
    commit,
    base: env.OFS_TASK_BASE,
    notes: [...notes, ...(played?.notes ?? [])].map(withoutPlaces),
  };
  const text = documentOf(told);
  writeFileSync(DOCUMENT, text);
  const missing = told.steps.flatMap(({ missing: what }, index) =>
    what === undefined ? [] : [`step ${index + 1}: ${what}`],
  );
  return {
    recorded: text.includes("<video"),
    missing: [...missing, ...told.notes],
    bytes: Buffer.byteLength(text),
    commit,
    times: { ...times, ...played?.times },
  };
}

const started = Date.now();
let outcome;
try {
  outcome = record(process.env);
} catch (error) {
  outcome = { recorded: false, missing: [withoutPlaces(error.message)] };
}
try {
  // The pictures, and the pages before the change.
  rmSync(WORK, { recursive: true, force: true });
  outcome.seconds = Math.round((Date.now() - started) / 100) / 10;
  if (process.env.OFS_OUTPUTS_FILE)
    writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
} catch (error) {
  outcome.missing.push(error.message);
}
const size = outcome.bytes === undefined ? "no document" : `${outcome.bytes} bytes`;
process.stdout.write(
  `walkthrough: ${outcome.recorded ? "recorded" : "not recorded"}, ${size}, ${outcome.seconds} s\n`,
);
for (const line of outcome.missing) process.stdout.write(`walkthrough: ${line}\n`);
