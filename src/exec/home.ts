import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** The fields of a factory that decide where its state lives. */
export interface FactoryIdentity {
  name: string;
  /** Absolute path of the factory root. */
  root: string;
}

/** `$OFS_HOME`, default `~/.ofs`. Read from the environment each time it is called. */
export function ofsHome(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env["OFS_HOME"];
  return fromEnv && fromEnv.trim() !== ""
    ? resolve(fromEnv)
    : join(homedir(), ".ofs");
}

/**
 * Where git component sources are cached: `$OFS_HOME/cache/components`. Here, so that reading the
 * machine config names it without loading the sources (373).
 */
export function defaultCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(ofsHome(env), "cache", "components");
}

/**
 * This build's CLI entry, `dist/cli/main.js`. The path is the same from this module as `tsc`
 * writes it (`dist/exec/`) and from the bundle (`dist/cli/`).
 */
export const CLI_ENTRY = fileURLToPath(
  new URL("../cli/main.js", import.meta.url),
);

/**
 * `$OFS_HOME/cli/<hash>`: the folder that holds an `ofs` which is this build's CLI on this Node
 * (D-direct-faults-3). It is first on the `PATH` of every command the runtime runs
 * (`command-env.ts`) and is written when the first of them starts (`commands.ts`): this names it
 * and writes nothing. Named by what the `ofs` in it starts, so two builds that share a home have
 * one each. Undefined where there is no built CLI (the sources, as the tests run them).
 */
export function ownCliFolder(home: string): string | undefined {
  if (!existsSync(CLI_ENTRY)) return undefined;
  const hash = createHash("sha256")
    .update(`${process.execPath}\n${CLI_ENTRY}`)
    .digest("hex")
    .slice(0, 12);
  return join(home, "cli", hash);
}

/** One line of the env file: `NAME=value`, with an optional `export ` and optional quotes. */
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

/**
 * The environment with the home's env file under it: `$OFS_HOME/.env`, the one place a person
 * writes what an agent needs (a token, `OFS_USE_OPENCODE=1`: docs/config.md). A name the real
 * environment already has is never replaced, `OFS_HOME` is never read from the file, and a line
 * that is not `NAME=value` is skipped. Nothing is expanded. The values go where the environment
 * goes (to the agents) and nowhere else: never to a log, an event or a message.
 */
/** Set by `withEnvFile`: the names the home's env file holds, separated by commas. */
export const ENV_FILE_NAMES = "OFS_ENV_FILE_NAMES";

export function withEnvFile(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  let text: string;
  try {
    text = readFileSync(join(ofsHome(env), ".env"), "utf8");
  } catch {
    return env;
  }
  const out: NodeJS.ProcessEnv = { ...env };
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [, name, raw] = ENV_LINE.exec(line) ?? [];
    if (name === undefined || raw === undefined || name === "OFS_HOME")
      continue;
    names.push(name);
    if (env[name] !== undefined) continue;
    const quoted = /^(["'])(.*)\1$/.exec(raw);
    out[name] = quoted?.[2] ?? raw;
  }
  // The names the file holds, never a value: a key a person wrote there is theirs on purpose.
  out[ENV_FILE_NAMES] = names.join(",");
  return out;
}

/**
 * A reader of a home's file, for one that is read often: a runner reads its config on every pass.
 * The file is read every time, and its text parsed only when it changed. What `parsed` makes of it
 * is plain data, and each call gives a copy, so what one caller does to its value reaches no other.
 */
export function parsedOnce<T>(
  parsed: (text: string) => T,
): (file: string) => T {
  const lastRead = new Map<string, { text: string; value: T }>();
  return (file) => {
    const text = readFileSync(file, "utf8");
    let last = lastRead.get(file);
    if (last?.text !== text) {
      last = { text, value: parsed(text) };
      lastRead.set(file, last);
    }
    return structuredClone(last.value);
  };
}

/** Lowercase `[a-z0-9-]` slug, never empty, at most 40 characters. */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug === "" ? "factory" : slug;
}

/** Factory id: slug of the name plus a short hash of the factory's absolute path. */
export function factoryId(factory: FactoryIdentity): string {
  const hash = createHash("sha256")
    .update(resolve(factory.root))
    .digest("hex")
    .slice(0, 8);
  return `${slugify(factory.name)}-${hash}`;
}

/**
 * `$OFS_HOME/factory-sources/<hash of the folder>/<commit>`: the files of a registered factory's
 * folder at one commit of its source branch, copied out of git once (docs/config.md, 414).
 */
export function factorySnapshotPath(
  folder: string,
  commit: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const hash = createHash("sha256").update(folder).digest("hex").slice(0, 12);
  return join(ofsHome(env), "factory-sources", hash, commit);
}

/**
 * `$OFS_HOME/factory-sources/rebuilt.log`: one line for each copy of a commit that did not match
 * the commit and was rebuilt from git (427).
 */
export function factorySourcesLog(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return join(ofsHome(env), "factory-sources", "rebuilt.log");
}

/**
 * The factory's folder inside the copy at `copy` (a `factorySnapshotPath`): the copy holds the
 * repository's paths under `tree/`, and `factory-path` names the factory's folder among them
 * (417). Undefined when the copy is not whole: a file `SNAPSHOT_FILES` lists is gone or not
 * of its size, or the factory's `factory.yaml` is not there.
 */
export function snapshotFactoryRoot(copy: string): string | undefined {
  let prefix: string;
  let listed: unknown;
  try {
    prefix = readFileSync(join(copy, "factory-path"), "utf8");
    listed = JSON.parse(readFileSync(join(copy, SNAPSHOT_FILES), "utf8"));
  } catch {
    return undefined;
  }
  const files = snapshotFilesSchema.safeParse(listed);
  if (!files.success || !files.data.every(([p, size]) => holds(copy, p, size)))
    return undefined;
  const root = join(copy, "tree", ...prefix.split("/").filter((p) => p !== ""));
  return existsSync(join(root, "factory.yaml")) ? root : undefined;
}

/** The list of a copy's files, each with its size, written when the copy is (417). */
export const SNAPSHOT_FILES = "files.json";

const snapshotFilesSchema = z.array(z.tuple([z.string(), z.number()]));

/** Whether the copy holds the file `path` (from the top of the repository) of `size` bytes. */
function holds(copy: string, path: string, size: number): boolean {
  try {
    const found = statSync(join(copy, "tree", ...path.split("/")));
    return found.isFile() && found.size === size;
  } catch {
    return false;
  }
}

export interface FactoryPaths {
  home: string;
  id: string;
  /** `$OFS_HOME/factories/<id>` */
  dir: string;
  /** `$OFS_HOME/factories/<id>/state.db` */
  stateDb: string;
  /** `$OFS_HOME/factories/<id>/workspaces` */
  workspaces: string;
}

export function factoryPaths(
  factory: FactoryIdentity,
  env: NodeJS.ProcessEnv = process.env,
): FactoryPaths {
  const home = ofsHome(env);
  const id = factoryId(factory);
  const dir = join(home, "factories", id);
  return {
    home,
    id,
    dir,
    stateDb: join(dir, "state.db"),
    workspaces: join(dir, "workspaces"),
  };
}

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The runtime's record of a task's worktrees, a file in the task's workspace folder (`src/registry/manifest.ts`). */
export const WORKSPACE_MANIFEST = ".ofs-workspace.json";

/** `$OFS_HOME/factories/<id>/workspaces/<task>`. Rejects task ids that could escape the folder. */
export function taskWorkspacePath(paths: FactoryPaths, taskId: string): string {
  if (!SAFE_ID.test(taskId))
    throw new Error(`invalid task id: ${JSON.stringify(taskId)}`);
  return join(paths.workspaces, taskId);
}

/**
 * Every spelling of a folder a log may hold: the path as this machine builds it, and its resolved
 * one when a link makes them differ (`/tmp` is `/private/tmp` on macOS, and `$OFS_HOME` may itself
 * be reached through a link). A reader that asks whether a path is **inside a task's workspace**
 * must know both, or an agent's own absolute path reads as outside it.
 *
 * One implementation: the improvement report and the control room's numbers group a refused
 * request by the same rule, so they must agree on where the workspace is (decision 190).
 */
function workspaceSpellings(dir: string): string[] {
  const out = [dir];
  try {
    const real = realpathSync(dir);
    if (real !== dir) out.push(real);
  } catch {
    // The workspace was cleaned, or never made: the path as given is all there is.
  }
  return out;
}

/** Every spelling of the workspace folder of one task of one factory. */
export function taskWorkspaceSpellings(
  paths: FactoryPaths,
  taskId: string,
): string[] {
  return workspaceSpellings(join(paths.workspaces, taskId));
}

/**
 * The factory of the home `home` that has a workspace for the task `taskId`, or undefined when
 * none does: an id that came from outside (a variable) counts only when the home knows it.
 */
export function factoryOfTask(
  home: string,
  taskId: string,
): string | undefined {
  if (!SAFE_ID.test(taskId)) return undefined;
  const factories = join(home, "factories");
  try {
    return readdirSync(factories).find((id) =>
      existsSync(join(factories, id, "workspaces", taskId)),
    );
  } catch {
    return undefined; // no factory has run on this home
  }
}

/** Seven to sixty-four hex digits: an abbreviated or full commit id (SHA-1 or SHA-256). */
const COMMIT_ID = /^[0-9a-f]{7,64}$/i;

/**
 * Characters and sequences `git check-ref-format` refuses (`.lock` at the end of any part), and
 * a leading `-` (an option to git).
 */
const NOT_A_NAME =
  /[\s~^:?*[\\]|\.\.|\/\/|@\{|^[-/.]|[/.]$|\.lock(?:\/|$)|\/\./;

/** A part named `HEAD`: `origin/HEAD` is an alias of the remote's default branch, not a branch. */
const HEAD_PART = /(?:^|\/)HEAD$/;

/**
 * Why `name` cannot be the branch of a factory's `source.branch` (docs/config.md, 414);
 * undefined when it can. A short branch name, local (`main`) or remote-tracking (`origin/main`).
 * A commit id is refused: the source is a name that moves.
 */
export function branchSourceProblem(name: string): string | undefined {
  if (name === "")
    return "must name a branch (for example origin/main or main)";
  if (COMMIT_ID.test(name))
    return "a commit id is not accepted: name a branch, which moves (for example origin/main or main)";
  if (HEAD_PART.test(name) || name === "@" || name.startsWith("refs/"))
    return "must be the short name of a branch (for example origin/main or main), not HEAD or an alias";
  const control = [...name].some((c) => c < " " || c === "\u007f");
  if (control || NOT_A_NAME.test(name)) return "is not a branch name";
  return undefined;
}
