/**
 * Git repositories built once per test process and copied per test.
 *
 * A test that needs "a repository with one commit holding these files" used to run `git init`,
 * `add`, `commit` (and `remote add`, `push`) itself, in every test. Now the first call with a set
 * of files builds the repository with git, and each call copies it: a copy is a real repository
 * with real objects, not a stand-in, and a test changes its own copy as it likes. The rule for
 * when a test builds a repository itself is in docs/quality.md.
 *
 * The folders live under the temp directory and go when the process ends.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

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

const built = new Map<string, string>();
let holder: string | undefined;

/** The folder the templates of this process live in; removed when the process ends. */
function templates(): string {
  if (holder === undefined) {
    const made = mkdtempSync(join(tmpdir(), "ofs-repo-template-"));
    holder = made;
    process.once("exit", () => rmSync(made, { recursive: true, force: true }));
  }
  return holder;
}

function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

/** Builds one fixture in this process and keeps it for the next copy. */
function build(key: string, seed: (dir: string) => void): string {
  const known = built.get(key);
  if (known !== undefined) return known;
  const dir = mkdtempSync(join(templates(), "repo-"));
  try {
    seed(dir);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  built.set(key, dir);
  return dir;
}

/** A repository on `main` with one commit, `initial`, holding `files`. */
function checkout(files: Record<string, string>): string {
  return build(`checkout\0${JSON.stringify(files)}`, (dir) => {
    git(dir, "init", "-q", "-b", "main");
    writeFiles(dir, files);
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "initial");
  });
}

function copy(source: string, dir: string): string {
  mkdirSync(dir, { recursive: true });
  cpSync(source, dir, { recursive: true });
  return dir;
}

/** A copy of the repository of `files` in `dir`: `main` with one commit, no remote. */
export function copyRepo(dir: string, files: Record<string, string>): string {
  return copy(checkout(files), dir);
}

/** A copy of a bare repository holding the same, at `dir`: `main` with one commit. */
export function copyRemote(dir: string, files: Record<string, string>): string {
  return copy(remote(files), dir);
}

function remote(files: Record<string, string>): string {
  return build(`remote\0${JSON.stringify(files)}`, (bare) => {
    const work = checkout(files);
    git(bare, "init", "--bare", "-q", "-b", "main");
    git(work, "push", "-q", bare, "main");
  });
}

/** A copy of Git's initial clone of the matching bare fixture, bound to this test's remote. */
export function copyCheckout(
  dir: string,
  files: Record<string, string>,
  origin: string,
): string {
  const source = build(`clone\0${JSON.stringify(files)}`, (seed) => {
    git(dirname(seed), "clone", "-q", "--no-hardlinks", remote(files), seed);
    // Keep Git's branch tracking configuration and refs, without retaining a path to the seed.
    git(seed, "config", "--local", "--remove-section", "remote.origin");
  });
  copy(source, dir);
  addOrigin(dir, origin);
  return dir;
}

/** A copy of a real repository for a named scenario whose setup takes more than a file map. */
export function copyGitFixture(
  dir: string,
  scenario: string,
  seed: (dir: string) => void,
): string {
  return copy(build(`scenario\0${scenario}`, seed), dir);
}

/** What `git remote add origin <url>` writes to a repository's config. */
export function addOrigin(repo: string, url: string): void {
  const config = join(repo, ".git", "config");
  const escaped = url.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  const text = readFileSync(config, "utf8");
  writeFileSync(
    config,
    `${text.endsWith("\n") ? text : `${text}\n`}[remote "origin"]\n\turl = "${escaped}"\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`,
  );
}
