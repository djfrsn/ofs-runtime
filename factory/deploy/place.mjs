// Where the releases of this repository's own runtime stand on this machine, and what can be asked of them
// (docs/deploying.md, "This repository's own factory"). `keep.mjs` moves from one to another, and
// `own.mjs` asks it to.
//
//   $OFS_HOME/releases/v0.3.2/       a release, installed and built. Only a whole one has this name
//   $OFS_HOME/releases/current       a link to the one that runs. Moving it is what changes the version
//   $OFS_HOME/releases/saved/        copies of the saved data. Nothing removes them
//   $OFS_HOME/releases/request.json  what a task asked for (own.mjs writes it)
//   $OFS_HOME/releases/move.json     what became of it, and how far it is (keep.mjs writes it)
//   $OFS_HOME/releases/keeper.json   the process that keeps the runner (keep.mjs writes it)
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const HOME = resolve(process.env.OFS_HOME || join(homedir(), ".ofs"));
const ROOT = join(HOME, "releases");
export const REQUEST = join(ROOT, "request.json");
export const MOVE = join(ROOT, "move.json");
export const KEEPER = join(ROOT, "keeper.json");
export const SAVED = join(ROOT, "saved");
const CURRENT = join(ROOT, "current");
const MAX_BUFFER = 256 * 1024 * 1024;

export const folderOf = (release) => join(ROOT, release);
export const programOf = (release) => join(folderOf(release), "dist", "cli", "main.js");
export const line = (text, most = 300) =>
  String(text).replace(/\s+/g, " ").trim().slice(0, most);

export function read(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Whole or not at all, also when the machine stops. */
export function write(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, `${JSON.stringify(value, undefined, 2)}\n`, { flush: true });
  renameSync(`${file}.part`, file);
}

/** The release that runs, or that the next start runs; undefined before the first. */
export function current() {
  try {
    return readlinkSync(CURRENT);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** The one step that changes the version, for the runner and for a person's own `ofs`. */
export function pointAt(release) {
  const next = `${CURRENT}.part`;
  rmSync(next, { force: true });
  symlinkSync(release, next);
  renameSync(next, CURRENT);
}

/** The line that names the error, where a program that broke prints its source and stack around it. */
const reason = (text) => text.split("\n").find((each) => /^(\w*Error|error|fatal)\b.*: /.test(each)) ?? text;

/** Runs a program to its end; throws with what it said when it fails, under the name `what`. */
function done(what, program, args, options = {}) {
  const run = spawnSync(program, args, { encoding: "utf8", maxBuffer: MAX_BUFFER, ...options });
  if (run.error) throw new Error(`${what} could not be run: ${run.error.message}`);
  if (run.status !== 0)
    throw new Error(`${what} failed: ${line(reason(run.stderr || run.stdout || ""))}`);
  return run.stdout;
}

/** git without a person's hooks and without asking anybody. */
export const git = (cwd, ...args) =>
  done(`git ${args[0]}`, "git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });

/** `ofs` of a release, to its end. In the home's folder, where no checkout chooses a factory. */
export const ofs = (release, ...args) =>
  done(`ofs ${args[0]} of ${release}`, process.execPath, [programOf(release), ...args], { cwd: HOME });

/** The commit of a release, fetched into the repository `cwd` is in when it is not there yet. */
export function commitOf(cwd, release) {
  const ref = `refs/tags/${release}`;
  const known = () => git(cwd, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`).trim();
  try {
    return known();
  } catch {
    git(cwd, "fetch", "--quiet", "--no-tags", "origin", `${ref}:${ref}`);
    return known();
  }
}

/** Installs and builds a release beside the one that runs; one that is there already is left alone. */
export function install(cwd, release) {
  const folder = folderOf(release);
  if (existsSync(folder)) return;
  const part = `${folder}.part`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(ROOT, { recursive: true });
  const remote = git(cwd, "remote", "get-url", "origin").trim();
  git(cwd, "clone", "--quiet", "--depth", "1", "--branch", release, remote, part);
  const loud = { cwd: part, stdio: "inherit" };
  done("npm ci of the app", "npm", ["ci", "--no-audit", "--no-fund", "--prefix", "app"], loud);
  // Builds too.
  done("npm ci", "npm", ["ci", "--no-audit", "--no-fund"], loud);
  const program = join(part, "dist", "cli", "main.js");
  chmodSync(program, 0o755);
  const told = (what, ...args) => done(`${what} of ${release}`, process.execPath, [program, ...args]);
  const version = `v${told("ofs", "--version").trim()}`;
  if (version !== release) throw new Error(`${release} says that it is ${version}`);
  told("ofs validate", "validate", join(part, "factory"));
  renameSync(part, folder);
}

/**
 * Which formats a release reads and writes, by its own code: `{ version, store, events, beside }`, what
 * two runners compare too (`thisBuild`). Asked in a process of its own.
 */
export function formatsOf(release) {
  const module = pathToFileURL(join(folderOf(release), "dist", "runtime", "taking-over.js")).href;
  const asks = `import(${JSON.stringify(module)}).then((m) => console.log(JSON.stringify(m.thisBuild())))`;
  return JSON.parse(done(`asking ${release} for its formats`, process.execPath, ["-e", asks]));
}

/** What a release does to the saved data, in words; empty when it leaves its form as it is. */
export function changeOfData(from, to) {
  const names = { store: "the state store", events: "the event log" };
  return Object.entries(names)
    .filter(([key]) => from[key] !== to[key])
    .map(([key, name]) => `${name} goes from format ${from[key]} to ${to[key]}`)
    .join(", and ");
}

/** Whether the process `pid` runs this keeper: after a restart of the machine another may have its id. */
function keeps(pid) {
  const run = spawnSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf8" });
  return run.status === 0 && run.stdout.includes("keep.mjs");
}

/** The keeper that is alive: `{ pid, checkout, port }`. */
export function keeper() {
  const known = read(KEEPER);
  return known !== undefined && keeps(known.pid) ? known : undefined;
}

export const statusOf = (release) => JSON.parse(ofs(release, "status", "--json"));

/** Whether the control room answers; one that asks for an access token does. */
async function answers(port) {
  try {
    const reply = await fetch(`http://127.0.0.1:${port}/api/runner`, {
      signal: AbortSignal.timeout(5000),
    });
    await reply.arrayBuffer();
    return reply.ok || reply.status === 401;
  } catch {
    return false;
  }
}

/** `{ healthy, said }` of the release that is to run: its runner, and its control room. */
export async function look(release, port) {
  const { alive, version, pid } = statusOf(release);
  if (!alive) return { healthy: false, said: "no runner is alive" };
  if (`v${version}` !== release)
    return { healthy: false, said: `the runner is of v${version}, not of ${release}` };
  if (!(await answers(port)))
    return { healthy: false, said: `the control room does not answer on port ${port}` };
  return {
    healthy: true,
    said: `the runner is of ${release} (process ${pid}), and the control room answers on port ${port}`,
  };
}

const paths = (text) => text.split("\0").filter(Boolean);
const only = (checkout, side, from, to) =>
  paths(git(checkout, "diff", "--name-only", "-z", "--no-renames", `--diff-filter=${side}`, from, to));

/** What stands where the path is to be: itself, or the file or link in place of a folder on the way to it. */
function standing(checkout, path) {
  const names = path.split("/");
  for (let many = 1; many <= names.length; many += 1) {
    const way = names.slice(0, many).join("/");
    const there = lstatSync(join(checkout, way), { throwIfNoEntry: false });
    if (there === undefined) return undefined;
    if (!there.isDirectory()) return way;
  }
  return path;
}

/** What git does not know where these paths are to be: a file, or the files in a folder that has the name. */
const unknown = (checkout, names) =>
  [...new Set(names.map((path) => standing(checkout, path)))]
    .filter((path) => path !== undefined)
    .flatMap((path) => paths(git(checkout, "ls-files", "--others", "-z", "--", `:(literal)${path}`)));

/** Why the factory's checkout cannot be moved without losing something of a person's; empty when it can. */
export function inTheWay(checkout, commit) {
  const holds = ["for-each-ref", "--count=1", "--format=%(refname)", "--contains", "HEAD"];
  if (git(checkout, ...holds) === "") return "the factory's checkout is on a commit that no branch and no tag holds";
  const changed = paths(git(checkout, "status", "--porcelain", "-z", "--untracked-files=no"));
  if (changed.length > 0)
    return `the factory's checkout has changes that are not committed (${line(changed[0], 80)})`;
  const [there] = unknown(checkout, only(checkout, "A", "HEAD", commit));
  return there === undefined ? "" : `the factory's checkout has a file ${there} that git does not know`;
}

/**
 * A git that was stopped with the machine left its lock. One from before the move is somebody else's, and
 * one whose git may still run is given time.
 */
function unlock(checkout, name, since) {
  const lock = resolve(checkout, git(checkout, "rev-parse", "--git-path", name).trim());
  for (let left = 100; left > 0 && existsSync(lock); left -= 1) pause(100);
  if (existsSync(lock) && statSync(lock).mtimeMs >= since) rmSync(lock);
}

/** The paths whose file in the checkout is not as in the commit. */
const differs = (checkout, commit) =>
  paths(git(checkout, "diff", "--name-only", "-z", "--no-renames", commit));

/** Whether what is at the path is not the file that the commit adds there. */
function isOther(checkout, path, commit, added) {
  if (!added.includes(path) || !lstatSync(join(checkout, path)).isFile()) return true;
  const has = git(checkout, "hash-object", `--path=${path}`, "--", path);
  return has !== git(checkout, "rev-parse", `${commit}:${path}`);
}

/**
 * Copies what `moveFiles` would overwrite into `folder`, and says which files. The checkout was clean when
 * the move began, so a file that is as in neither of the two commits was changed since, by a person, or was
 * half written when an earlier `moveFiles` was cut off.
 */
export function setAside(checkout, { from, to }, folder) {
  const notNew = new Set(differs(checkout, to));
  const added = only(checkout, "A", from, to);
  const changed = differs(checkout, from).filter((path) => notNew.has(path));
  const files = [
    ...changed.filter((path) => standing(checkout, path) === path),
    ...unknown(checkout, [...changed, ...added]).filter((path) => isOther(checkout, path, to, added)),
  ];
  const there = [...new Set(files)];
  for (const path of there) cpSync(join(checkout, path), join(folder, path), { recursive: true, verbatimSymlinks: true });
  return there;
}

/**
 * Puts the files of the factory's checkout on a commit, from the one it was on when the move began; no
 * branch is moved. What a person changed since is overwritten: `setAside` comes first. A move that was cut
 * off is simply made again.
 */
export function moveFiles(checkout, { from, to, since }) {
  for (const name of ["index.lock", "HEAD.lock"]) unlock(checkout, name, since);
  git(checkout, "checkout", "--quiet", "--force", "--detach", to);
  // What a cut-off checkout left; a folder that now has the name of such a file is the new commit's.
  const gone = only(checkout, "D", from, to);
  for (const path of unknown(checkout, gone).filter((path) => gone.includes(path))) rmSync(join(checkout, path));
}
