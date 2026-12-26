// Finds the commit to release, and puts a task's worktree on it (docs/releasing.md). It knows nothing
// of how a release is made, so it serves whichever system does that: examples/release-please-factory
// holds the same file.
//
//   node tested.mjs list <command>   the command of a poll trigger: `<command>` prints the newest
//                                    tested commit, and the item that starts its release is listed.
//                                    When it prints none, nothing is listed, with what it said.
//   node tested.mjs take             the command of the stage before the release: it puts the task's
//                                    worktree on the commit its item names and writes
//                                      { "result": "release", "commit": "..." }, or
//                                      { "result": "nothing", "reason": "..." }
//                                    when the newest release holds that commit already.
//
// What was released is read from the tags `v<number>.<number>.<number>` of the remote, each time anew:
// nothing is kept here. A tag stands on a commit of main, or on a commit of its own whose parent is one.
//
// Exit code 75: the remote did not answer, run it again later. `take` changes the task's own branch
// only, and may be run twice.
import { spawnSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const REMOTE = "origin";
export const BRANCH = "main";
const RETRY = 75;
const MAX_BUFFER = 256 * 1024 * 1024;
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const VERSION_TAG = /^refs\/tags\/v(\d+)\.(\d+)\.(\d+)$/;

/** The remote or the forge did not do what it was asked: the next run may get further. */
export class Later extends Error {}

/** One line of at most 300 characters, without the sign-in of an address. */
export const plain = (text) =>
  String(text)
    .replace(/(:\/\/)[^\s/@]+@/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

/** Runs git without a person's hooks and without asking anybody; never throws for its exit code. */
export function gitRun(cwd, args, { input, env } = {}) {
  const run = spawnSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    input,
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    timeout: 300_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env },
  });
  if (run.error) throw new Error(`git could not be run: ${run.error.message}`);
  return run;
}

/** What git printed, as it printed it. */
export function git(cwd, args, options) {
  const run = gitRun(cwd, args, options);
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${plain(run.stderr)}`);
  return run.stdout;
}

/** The same for a call that asks the remote. */
export function gitAsk(cwd, args) {
  const run = gitRun(cwd, args);
  if (run.status !== 0) throw new Later(`git ${args[0]}: ${plain(run.stderr)}`);
  return run.stdout;
}

/** Whether `later` holds `commit`; a commit holds itself. */
export function holds(cwd, later, commit) {
  const run = gitRun(cwd, ["merge-base", "--is-ancestor", commit, later]);
  if (run.status > 1) throw new Error(`git merge-base failed: ${plain(run.stderr)}`);
  return run.status === 0;
}

const byVersion = (a, b) =>
  a.version[0] - b.version[0] || a.version[1] - b.version[1] || a.version[2] - b.version[2];

/**
 * The remote as it is now, with its commits and tags fetched and no ref of this checkout changed:
 * `{ main, plans, releases }`. A release is `{ name, tag, version, base }`, lowest version first;
 * `base` is the commit of main it holds.
 */
export function readRemote(cwd) {
  const branch = `refs/heads/${BRANCH}`;
  const asked = [branch, "refs/heads/plans", "refs/tags/v*"];
  const ids = new Map(
    gitAsk(cwd, ["ls-remote", REMOTE, ...asked])
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t").toReversed()),
  );
  const main = ids.get(branch);
  if (main === undefined) throw new Error(`the remote ${REMOTE} has no branch ${BRANCH}`);
  const tags = [...ids.keys()].filter((ref) => VERSION_TAG.test(ref));
  const refs = [branch, ...(ids.has("refs/heads/plans") ? ["refs/heads/plans"] : []), ...tags];
  const quiet = ["--quiet", "--no-tags", "--no-write-fetch-head", "--refmap="];
  gitAsk(cwd, ["fetch", ...quiet, REMOTE, ...refs]);
  const releases = tags.map((ref) => {
    const commit = ids.get(`${ref}^{}`) ?? ids.get(ref);
    const base = holds(cwd, main, commit)
      ? commit
      : git(cwd, ["rev-parse", "--verify", `${commit}^`]).trim();
    const version = VERSION_TAG.exec(ref).slice(1).map(Number);
    return { name: ref.slice("refs/tags/".length), tag: ids.get(ref), version, base };
  });
  return { main, plans: ids.get("refs/heads/plans"), releases: releases.toSorted(byVersion) };
}

/** Why `commit` gets no new release; undefined when it is newer than the last one. */
export function whyNot(cwd, { main, releases }, commit) {
  if (!holds(cwd, main, commit)) return `${BRANCH} does not hold ${commit}`;
  const last = releases.at(-1);
  if (last === undefined) return undefined;
  if (holds(cwd, last.base, commit)) return `${last.name} holds ${commit} already`;
  if (!holds(cwd, commit, last.base)) return `${commit} does not hold what ${last.name} released`;
  return undefined;
}

/** Writes the outputs of a stage; without a runtime there is nobody to read them. */
export function writeOutputs(outputs) {
  if (process.env.OFS_OUTPUTS_FILE)
    writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(outputs));
}

/** Runs a stage's work; its exit code says whether the runtime runs it again. */
export async function asStage(work) {
  try {
    const outputs = await work();
    writeOutputs(outputs);
    process.stdout.write(`${JSON.stringify(outputs)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    if (error instanceof Later) writeOutputs({ waiting: plain(error.message).slice(0, 200) });
    process.exitCode = error instanceof Later ? RETRY : 1;
  }
}

function list(command) {
  const ran = spawnSync(command, { shell: true, encoding: "utf8", maxBuffer: MAX_BUFFER });
  const commit = (ran.stdout ?? "").trim();
  if (ran.status !== 0 || !COMMIT.test(commit)) {
    process.stderr.write(ran.stderr?.trim() || `\`${command}\` named no commit\n`);
    return;
  }
  const item = {
    key: commit,
    title: `Release ${commit.slice(0, 12)}`,
    request: `The commit: ${commit}`,
    // A factory may refuse a request without criteria.
    criteria: [`Given the tested commit ${commit}, then a release holds it.`],
  };
  process.stdout.write(`${JSON.stringify(item)}\n`);
}

/** The commit that the item which started this task names. */
function commitOfTask() {
  const shown = spawnSync(`ofs show ${process.env.OFS_TASK_ID} --json`, {
    shell: true,
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
  });
  if (shown.status !== 0) throw new Error(`the task could not be read: ${plain(shown.stderr)}`);
  const key = JSON.parse(shown.stdout).trigger?.key ?? "";
  if (!COMMIT.test(key))
    throw new Error("this stage is for the tasks that the automation of the releases starts");
  return key;
}

function take(cwd, script) {
  const commit = commitOfTask();
  const reason = whyNot(cwd, readRemote(cwd), commit);
  if (reason !== undefined) return { result: "nothing", reason };
  // The release runs the scripts of the commit it releases. One from before they were there has none.
  const path = relative(realpathSync(cwd), script).split(sep).join("/");
  if (!path.startsWith("../") && gitRun(cwd, ["cat-file", "-e", `${commit}:${path}`]).status !== 0)
    return { result: "nothing", reason: `${commit} is from before ${path} was there` };
  git(cwd, ["reset", "--quiet", "--hard", commit]);
  return { result: "release", commit };
}

const script = process.argv[1] && realpathSync(process.argv[1]);
if (script && import.meta.url === pathToFileURL(script).href) {
  const [what, ...words] = process.argv.slice(2);
  if (what === "list" && words.length > 0) list(words.join(" "));
  else if (what === "take") await asStage(() => take(process.cwd(), script));
  else {
    process.stderr.write("usage: node tested.mjs list <command> | take\n");
    process.exitCode = 2;
  }
}
