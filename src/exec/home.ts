import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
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
 * the commit and was rebuilt from git (D-snapcheck-1).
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
