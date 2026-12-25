/**
 * Copies of a folder that holds an OFS home (`home`) and what its factories use, each at a path of
 * its own, so that the tests that have one can run beside each other.
 *
 * A copy holds the absolute paths of the folder it was built in (the registry, the state
 * databases, the worktrees' `gitdir` files). What is copied is a folder in `<dir>`, a name of a
 * fixed prefix and six random characters, so a copy has the same length of path as its template,
 * and its paths are made right by swapping that one folder name for the copy's, byte for byte. That
 * also holds for a database, whose pages have no checksum of their own paths; git's object files are
 * skipped (they hold no path, and are compressed). Nothing is shared between copies.
 */
import {
  chmodSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parse } from "yaml";
import { factoryId } from "../../src/exec/home.js";

/** Every file under `dir` but git's object folders, which hold no path. */
function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "objects") yield* files(path);
    } else if (entry.isFile()) yield path;
  }
}

/** Scan the settled template once. Keep the index outside the copied tree. */
function indexPaths(dir: string, folder: string): void {
  const root = join(dir, folder);
  const ids = registryOf(join(root, "home")).map((entry) => entry.id);
  const needles = [basename(dir), ...ids].map((value) => Buffer.from(value));
  const paths: string[] = [];
  for (const path of files(root)) {
    const bytes = readFileSync(path);
    if (needles.some((needle) => bytes.includes(needle)))
      paths.push(relative(root, path));
  }
  writeFileSync(join(dir, "paths"), paths.join("\0"));
}

/** Swaps each `[from, to]` (the same length) in every file that holds it. */
function repath(
  template: string,
  root: string,
  swaps: Array<[string, string]>,
): void {
  const pairs = swaps.map(([from, to]) => [Buffer.from(from), Buffer.from(to)]);
  const paths = readFileSync(join(template, "paths"), "utf8").split("\0");
  for (const name of paths) {
    const path = join(root, name);
    const bytes = readFileSync(path);
    let changed = false;
    for (const [needle, swap] of pairs) {
      if (needle === undefined || swap === undefined) continue;
      for (
        let at = bytes.indexOf(needle);
        at >= 0;
        at = bytes.indexOf(needle, at + needle.length)
      ) {
        swap.copy(bytes, at);
        changed = true;
      }
    }
    if (!changed) continue;
    // A file git wrote may be read-only, and on Windows git hides its dot files, which cannot be
    // opened to be truncated: make it writable and write over the bytes in place (same length).
    chmodSync(path, statSync(path).mode | 0o600);
    writeFileSync(path, bytes, { flag: "r+" });
  }
}

/**
 * Moves what a database's write-ahead log holds into the database file, so a copy is the file
 * alone: a log has a checksum over its frames, and the bytes of a log are not rewritten.
 */
function settleDatabases(root: string): void {
  for (const path of files(root)) {
    if (!path.endsWith(".db")) continue;
    const db = new DatabaseSync(path);
    try {
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
  }
}

function registryOf(
  home: string,
): Array<{ id: string; name: string; path: string }> {
  const config: {
    factories?: Array<{ id: string; name: string; path: string }>;
  } = parse(readFileSync(join(home, "config.yaml"), "utf8"));
  return config.factories ?? [];
}

/** Fixes the copied registry, state and worktrees to use the copy's paths. */
function movePaths(template: string, dir: string, folder: string): void {
  const root = join(dir, folder);
  // A factory's id holds a hash of its path, and its state lives in a folder of that name.
  const from = basename(template);
  const to = basename(dir);
  const swaps: Array<[string, string]> = [[from, to]];
  const home = join(root, "home");
  for (const entry of registryOf(home)) {
    const id = factoryId({
      name: entry.name,
      root: entry.path.replace(from, to),
    });
    swaps.push([entry.id, id]);
  }
  // Indexed paths still name the original factory folders until this pass is complete.
  repath(template, root, swaps);
  for (const [oldId, id] of swaps.slice(1)) {
    renameSync(join(home, "factories", oldId), join(home, "factories", id));
    // A plugin's binding and its last start are files named by the factory's id.
    for (const area of ["enabled", "runs"])
      for (const plugin of namesIn(join(home, "plugins", area))) {
        const kept = join(home, "plugins", area, plugin);
        if (existsSync(join(kept, `${oldId}.json`)))
          renameSync(join(kept, `${oldId}.json`), join(kept, `${id}.json`));
      }
  }
}

const namesIn = (folder: string): string[] =>
  existsSync(folder) ? readdirSync(folder) : [];

/** Makes `folder` of the template `dir`, in which nothing is open any more, ready to be copied. */
export function settleTemplate(dir: string, folder: string): void {
  settleDatabases(join(dir, folder));
  indexPaths(dir, folder);
}

/** Copies `folder` of `template` to `dir`, a folder beside it with a name of the same length. */
export function copyTemplate(
  template: string,
  dir: string,
  folder: string,
): void {
  cpSync(join(template, folder), join(dir, folder), { recursive: true });
  movePaths(template, dir, folder);
}
