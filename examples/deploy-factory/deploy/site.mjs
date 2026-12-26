// What the two ways to put the web application to work share: its files, its processes, and what it says of
// itself. An application of yours needs its own of these: how it is fetched, started and asked.
//
//   $OFS_HOME/site/<release>/      the application at that release
//   $OFS_HOME/site/<release>.log   what it printed
//   $OFS_HOME/site/<release>.pid   its process, for a person; the commands ask the application for it
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export const SITE = join(process.env.OFS_HOME, "site");
/** Where people reach it. */
export const PORT = Number(process.env.SITE_PORT ?? 8080);
const UP_MS = 10_000;

export const say = (text) => process.stdout.write(`${text}\n`);

function git(...args) {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr}`);
  return run.stdout.trim();
}

export function read(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
}

/** Whole or not at all: the front reads it at every request. */
export function write(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, JSON.stringify(value));
  renameSync(`${file}.part`, file);
}

/** The folder of a release; it is fetched when it is not there. Build it here, before the rename. */
export function folderOf(release) {
  const folder = join(SITE, release);
  if (existsSync(folder)) return folder;
  rmSync(`${folder}.part`, { recursive: true, force: true });
  mkdirSync(SITE, { recursive: true });
  git("clone", "--quiet", "--depth", "1", "--branch", release, git("remote", "get-url", "origin"), `${folder}.part`);
  renameSync(`${folder}.part`, folder);
  return folder;
}

/** Starts a program that stays when this command has ended. */
export function start(program, name, env) {
  const log = openSync(join(SITE, `${name}.log`), "a");
  const child = spawn(process.execPath, [program], {
    cwd: dirname(program),
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, ...env },
  });
  child.unref();
  writeFileSync(join(SITE, `${name}.pid`), String(child.pid));
  return child;
}

/** What the health page on a port says: `{ ok, release, pid }`; undefined when nothing answers. */
export async function ask(port) {
  try {
    const reply = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
    return { ok: reply.ok, ...(await reply.json()) };
  } catch {
    return undefined;
  }
}

/** Whether it came to be so within the time an application may take. */
export async function until(is) {
  for (const end = Date.now() + UP_MS; Date.now() < end; ) {
    if (await is()) return true;
    await new Promise((done) => setTimeout(done, 50));
  }
  return false;
}

/** Ends the application on a port. It is asked for its process, so no other program is ended. */
export async function stop(port) {
  const there = await ask(port);
  if (there?.pid === undefined) return;
  process.kill(there.pid);
  if (!(await until(async () => (await ask(port)) === undefined)))
    throw new Error(`the application on port ${port} does not end`);
}

/** Has the release run on a port, in place of what runs there; throws when it does not answer. */
export async function runOn(port, release) {
  const answers = async () => (await ask(port))?.release === release;
  if (await answers()) return;
  const program = join(folderOf(release), "server.mjs");
  await stop(port);
  const child = start(program, release, { RELEASE: release, PORT: String(port) });
  const up = await until(async () => child.exitCode !== null || (await answers()));
  if (!up || child.exitCode !== null)
    throw new Error(`${release} does not answer on port ${port}: see ${join(SITE, `${release}.log`)}`);
}

/** The health check: what answers on the port is this release, and it says that it is well. */
export async function health(release, port = PORT) {
  const there = await ask(port);
  if (there === undefined) throw new Error(`nothing answers on port ${port}`);
  if (there.release !== release) throw new Error(`port ${port} answers as ${there.release}, not as ${release}`);
  if (!there.ok) throw new Error(`${release} answers on port ${port} that it is not healthy`);
  say(`${release} answers on port ${port} and is healthy`);
}

/** Runs the command that was asked for, and says on the last line why it failed. */
export async function main(commands) {
  try {
    await commands[process.argv[2]]();
  } catch (error) {
    process.stderr.write(`${error.message.trim()}\n`);
    process.exitCode = 1;
  }
}
