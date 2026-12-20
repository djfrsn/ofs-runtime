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

/** A repository on `main` with one commit, `initial`, holding `files`. */
function build(
  kind: "checkout" | "remote",
  files: Record<string, string>,
): string {
  const key = `${kind}\0${JSON.stringify(files)}`;
  const known = built.get(key);
  if (known !== undefined) return known;
  const root = mkdtempSync(join(templates(), `${kind}-`));
  const work = kind === "remote" ? join(root, "seed") : join(root, "repo");
  mkdirSync(work, { recursive: true });
  git(work, "init", "-q", "-b", "main");
  writeFiles(work, files);
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "initial");
  let result = work;
  if (kind === "remote") {
    result = join(root, "remote.git");
    mkdirSync(result);
    git(result, "init", "--bare", "-q", "-b", "main");
    git(work, "remote", "add", "origin", result);
    git(work, "push", "-q", "origin", "main");
  }
  built.set(key, result);
  return result;
}

/** A copy of the repository of `files` in `dir`: `main` with one commit, no remote. */
export function copyRepo(dir: string, files: Record<string, string>): string {
  mkdirSync(dir, { recursive: true });
  cpSync(build("checkout", files), dir, { recursive: true });
  return dir;
}

/** A copy of a bare repository holding the same, at `dir`: `main` with one commit. */
export function copyRemote(dir: string, files: Record<string, string>): string {
  mkdirSync(dir, { recursive: true });
  cpSync(build("remote", files), dir, { recursive: true });
  return dir;
}

/** What `git remote add origin <url>` writes to a repository's config. */
export function addOrigin(repo: string, url: string): void {
  const config = join(repo, ".git", "config");
  const escaped = url.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  const text = readFileSync(config, "utf8");
  writeFileSync(
    config,
    `${text.endsWith("\n") ? text : `${text}\n`}[remote "origin"]\n\turl = ${escaped}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`,
  );
}
