/**
 * What git made once in this test process, made again without starting git.
 *
 * The repositories of a file's tests are copies of one template (`repo-template.ts`), so the same
 * worktree and the same commit on it are made in test after test. Here git makes each the first
 * time; after that its files are put into the next copy: the objects, the index, the ref and its
 * log, the worktree's folder. They are git's own files, so what comes out is a repository like the
 * first (`repo-again.test.ts`). `refOf` and `headRef` read what git keeps in a plain file.
 */
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const IDENTITY = [
  "-c",
  "user.name=ofs-test",
  "-c",
  "user.email=ofs-test@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

function git(dir: string, ...args: string[]): void {
  execFileSync("git", [...IDENTITY, ...args], { cwd: dir, stdio: "pipe" });
}

/** The files of a folder by their path in it. */
type Files = Map<string, Buffer>;

function put(dir: string, files: Files): void {
  for (const [path, bytes] of files) {
    const file = join(dir, path);
    if (existsSync(file)) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
}

function filesOf(dir: string): Files {
  const paths = readdirSync(dir, { recursive: true, encoding: "utf8" });
  return new Map(
    paths
      .filter((path) => statSync(join(dir, path)).isFile())
      .map((path) => [path, readFileSync(join(dir, path))]),
  );
}

const without = (files: Files, name: string): Files =>
  new Map([...files].filter(([path]) => path !== name));

/** The git folder of a work tree, a linked worktree or a bare repository, and the shared one. */
interface GitDirs {
  own: string;
  common: string;
}

function gitDirs(dir: string): GitDirs {
  const dotGit = join(dir, ".git");
  if (!existsSync(dotGit)) return { own: dir, common: dir };
  if (statSync(dotGit).isDirectory()) return { own: dotGit, common: dotGit };
  const named = readFileSync(dotGit, "utf8").replace(/^gitdir: /, "");
  const own = resolve(dir, named.trim());
  const common = readFileSync(join(own, "commondir"), "utf8").trim();
  return { own, common: resolve(own, common) };
}

/** The branch `HEAD` is on, as `git symbolic-ref HEAD` prints it; "" when it is detached. */
export function headRef(dir: string): string {
  const text = readFileSync(join(gitDirs(dir).own, "HEAD"), "utf8").trim();
  return text.startsWith("ref: ") ? text.slice(5) : "";
}

/** The commit that `HEAD` or a ref by its full name is at, as `git rev-parse` prints it. */
export function refOf(dir: string, name = "HEAD"): string {
  const { own, common } = gitDirs(dir);
  const file = join(name === "HEAD" ? own : common, name);
  if (existsSync(file)) {
    const text = readFileSync(file, "utf8").trim();
    return text.startsWith("ref: ") ? refOf(dir, text.slice(5)) : text;
  }
  const packed = join(common, "packed-refs");
  const line = (existsSync(packed) ? readFileSync(packed, "utf8") : "")
    .split("\n")
    .find((one) => one.endsWith(` ${name}`));
  if (line === undefined) throw new Error(`${dir} has no ref ${name}`);
  return line.slice(0, line.indexOf(" "));
}

function setRef(common: string, name: string, id: string): void {
  const file = join(common, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${id}\n`);
}

/** Adds to what git notes of the moves of `HEAD` or of a branch: the reflog. */
function noteMove(gitDir: string, name: string, text: string): void {
  const file = join(gitDir, "logs", name);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, text);
}

/** The objects that have a file of their own. */
const looseObjects = (common: string): Files =>
  new Map(
    [...filesOf(join(common, "objects"))].filter(([path]) =>
      /^[0-9a-f]{2}[\\/]/.test(path),
    ),
  );

/** Keeps the objects a repository has now; the function returned puts them into a copy of it. */
export function keepObjects(dir: string): (to: string) => void {
  const kept = looseObjects(gitDirs(dir).common);
  return (to) => {
    put(join(gitDirs(to).common, "objects"), kept);
  };
}

interface Commit {
  id: string;
  index: Buffer;
  objects: Files;
  /** Its line in the reflog. */
  move: string;
}
const commits = new Map<string, Commit>();

/**
 * Commits `files` on the branch of the work tree `dir`, and returns the commit. The caller changed
 * nothing else there: the work tree and the index are as `HEAD` has them. The same commit in
 * another copy has the same id and the time of the first.
 */
export function commitAgain(
  dir: string,
  files: Record<string, string>,
  message: string,
): string {
  const { own, common } = gitDirs(dir);
  const key = JSON.stringify([refOf(dir), files, message]);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const known = commits.get(key);
  if (known !== undefined) {
    put(join(common, "objects"), known.objects);
    writeFileSync(join(own, "index"), known.index);
    setRef(common, headRef(dir), known.id);
    noteMove(own, "HEAD", known.move);
    noteMove(common, headRef(dir), known.move);
    return known.id;
  }
  const before = looseObjects(common);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", message);
  const id = refOf(dir);
  const moves = readFileSync(join(own, "logs", "HEAD"), "utf8").trimEnd();
  commits.set(key, {
    id,
    index: readFileSync(join(own, "index")),
    objects: new Map(
      [...looseObjects(common)].filter(([path]) => !before.has(path)),
    ),
    move: `${moves.slice(moves.lastIndexOf("\n") + 1)}\n`,
  });
  return id;
}

interface Worktree {
  /** The files in it. */
  tree: Files;
  /** What git keeps of it in the repository. */
  admin: Files;
  /** What git added to the repository's config, and the first line of the branch's reflog. */
  config: string;
  move: string;
}
const worktrees = new Map<string, Worktree>();

/** A path as git writes it. */
const written = (path: string) =>
  realpathSync.native(path).replaceAll("\\", "/");

/**
 * `git worktree add -b <branch> <tree> <start>` in the checkout `repo`; `start` is a ref by its
 * full name.
 */
export function worktreeAgain(
  repo: string,
  tree: string,
  branch: string,
  start = "refs/heads/main",
): void {
  const { common } = gitDirs(repo);
  const id = refOf(repo, start);
  const ref = `refs/heads/${branch}`;
  const config = join(common, "config");
  const admin = join(common, "worktrees", basename(tree));
  const key = JSON.stringify([basename(tree), branch, start, id]);
  const known = worktrees.get(key);
  // git gives a second worktree with the same folder name another name for its own.
  if (known !== undefined && !existsSync(admin)) {
    mkdirSync(tree, { recursive: true });
    put(tree, known.tree);
    put(admin, known.admin);
    writeFileSync(join(tree, ".git"), `gitdir: ${written(admin)}\n`);
    writeFileSync(join(admin, "gitdir"), `${written(tree)}/.git\n`);
    appendFileSync(config, known.config);
    setRef(common, ref, id);
    noteMove(common, ref, known.move);
    return;
  }
  const before = readFileSync(config, "utf8");
  // The short name of a remote's branch: with it git notes what the new branch follows.
  const from = start.replace(/^refs\/(?:heads|remotes)\//, "");
  git(repo, "worktree", "add", "-q", "-b", branch, tree, from);
  worktrees.set(key, {
    tree: without(filesOf(tree), ".git"),
    admin: without(filesOf(gitDirs(tree).own), "gitdir"),
    config: readFileSync(config, "utf8").slice(before.length),
    move: readFileSync(join(common, "logs", ref), "utf8"),
  });
}

/**
 * Puts the commit `HEAD` of `from` on `branch` of the bare repository `to`, as a push would leave
 * it. `to` has the commits before the ones made by `from`'s own test.
 */
export function putOn(to: string, from: string, branch = "main"): string {
  const id = refOf(from);
  keepObjects(from)(to);
  setRef(to, `refs/heads/${branch}`, id);
  return id;
}

/** `putOn` for a clone of `to`, which then knows, as after a push, where the branch is. */
export function pushAgain(to: string, clone: string, branch = "main"): string {
  const id = putOn(to, clone, branch);
  setRef(gitDirs(clone).common, `refs/remotes/origin/${branch}`, id);
  return id;
}
