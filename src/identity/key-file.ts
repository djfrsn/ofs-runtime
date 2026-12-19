/**
 * Where the key file of an App identity may be, and that it can be read at all (docs/config.md).
 *
 * The runtime reads that file only to sign a JSON Web Token, so a key an agent of this machine
 * could read or write would hand the identity to whatever runs in a task. A key inside a factory
 * folder, a task workspace or a checkout this machine maps is therefore refused, each with its
 * own reason, before the file is opened.
 *
 * The rule is applied to the paths the **file system** really has, not to the paths as they are
 * written: a key named through a symbolic link, or under a folder that is one, is the key it
 * resolves to, and a lexical comparison would let a link outside those folders name a key inside
 * one (decision 329).
 *
 * No reason names the key file's own path: these reasons become the message of a failed attempt
 * and so reach the event log, which carries nothing of a key, not even where it is
 * (docs/delivery.md). The path is in the machine config, where the person who wrote it looks.
 */
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

/** The folders a key file may not be in, as this machine has them. */
export interface KeyFilePlaces {
  /** `$OFS_HOME`: the task workspaces of every registered factory are under it. */
  home: string;
  /** The registered factories: their folders, and the ids their workspaces are named with. */
  factories: ReadonlyArray<{ id: string; name: string; path: string }>;
  /** The checkouts the machine config maps, by repository key. */
  checkouts: Readonly<Record<string, string>>;
}

/**
 * The path the file system really has for this one: every symbolic link of it resolved. A path
 * that does not exist is left as it is — it names nothing to follow, and the existence check
 * below reports it.
 */
function real(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/**
 * Whether `path` is `dir` or lies under it, with the links of both resolved first. Paths are
 * compared as this platform reads them (`relative` folds case on Windows).
 */
function inside(path: string, dir: string): boolean {
  const from = relative(real(dir), path);
  if (from === "") return true;
  return !from.startsWith("..") && !isAbsolute(from);
}

/**
 * The folder a key file may not be in, with the reason to give, or undefined when it is
 * elsewhere. `keyFile` is already the resolved path, so a link that points into one of these
 * folders is the file it points at.
 */
function forbiddenPlace(
  keyFile: string,
  places: KeyFilePlaces,
): string | undefined {
  for (const factory of places.factories) {
    const workspaces = join(places.home, "factories", factory.id, "workspaces");
    if (inside(keyFile, workspaces)) {
      return `it is inside the task workspaces of the factory ${factory.name}, which every agent of a task of that factory can read`;
    }
  }
  for (const factory of places.factories) {
    if (inside(keyFile, factory.path)) {
      return `it is inside the folder of the registered factory ${factory.name}, whose files are read with the factory`;
    }
  }
  for (const [repository, checkout] of Object.entries(places.checkouts)) {
    if (inside(keyFile, checkout)) {
      return `it is inside the checkout of ${repository}, so it would be part of that repository`;
    }
  }
  return undefined;
}

/**
 * Why this key file cannot be used, or undefined when it can: it is absolute, the file it really
 * is lies outside every folder a task reaches, and it is a file this process can read. Neither its
 * contents nor its path is ever named in the answer.
 */
export function keyFileProblem(
  keyFile: string,
  places: KeyFilePlaces,
): string | undefined {
  if (!isAbsolute(keyFile))
    return "the key file in the machine config is not an absolute path";
  // The file the path really names, so a symbolic link is judged by what it points at and not by
  // where the link itself sits (decision 329).
  const forbidden = forbiddenPlace(real(keyFile), places);
  if (forbidden !== undefined)
    return `the key file cannot be used: ${forbidden}; keep it outside every folder of this machine's factories, task workspaces and checkouts`;
  try {
    if (!statSync(keyFile).isFile()) return "the key file is not a file";
  } catch {
    return "the key file does not exist";
  }
  try {
    accessSync(keyFile, constants.R_OK);
  } catch {
    return "the key file cannot be read by this process";
  }
  return undefined;
}
