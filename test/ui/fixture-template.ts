/**
 * The fixture home of the control room's tests, built once per test run and copied per use.
 *
 * Building one runs three factories task by task, with a git repository and a worktree per task:
 * several hundred `git` processes, and a dozen test files used to build their own. Now the first
 * file to ask builds it (under a lock, so the others wait for it), and every file copies it.
 * A large fixture adds its bulk factory and tasks to one of those copies.
 *
 * `test/helpers/global-setup.ts` makes the run folder `OFS_FIXTURE_RUN` and removes it at the end.
 * Without it (another config, a file run on its own through a tool) every call builds its own,
 * as before.
 *
 * A copy holds the absolute paths of the folder it was built in (the registry, the state
 * databases, the worktrees' `gitdir` files). The folders have a fixed prefix per suite and six
 * random characters, so a copy has the same length of path as its template, and its paths are
 * made right by swapping that one folder name for the copy's, byte for byte. That also holds for
 * a database, whose pages have no checksum of their own paths; git's object files are skipped
 * (they hold no path, and are compressed). Nothing is shared between copies: a test may change
 * its fixture as it likes.
 */
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parse } from "yaml";
import { factoryId } from "../../src/exec/home.js";
import {
  makeFixtureHome,
  type FixtureManifest,
  type FixtureOptions,
} from "../../src/ui/fixture/make-fixture-home.js";
import { withQuietIntervals } from "../helpers/quiet-intervals.js";

/** Builds a fixture home whose times do not depend on how long the build takes. */
const buildFixtureHome: typeof makeFixtureHome = (...args) =>
  withQuietIntervals(() => makeFixtureHome(...args));

interface Layout {
  base: string;
  prefix: string;
  folder: string;
}

const serverLayout: Layout = {
  base: tmpdir(),
  prefix: "ofs-ui-fixture-",
  folder: "fx",
};

/** What a caller gets: a folder of its own, and the manifest with this folder's paths. */
export interface FixtureCopy {
  dir: string;
  manifest: FixtureManifest;
}

/** Resolves when `done()` is true (checked every 100 ms), rejects when it throws. */
function until(done: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const check = (): boolean => {
      try {
        if (!done()) return false;
        resolve();
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
      return true;
    };
    if (check()) return;
    const timer = setInterval(() => {
      if (check()) clearInterval(timer);
    }, 100);
  });
}

/** Builds the template under the run folder, or waits for the process that does. */
async function templateOf(run: string, layout: Layout): Promise<string> {
  const ready = join(run, "small.ready");
  const failed = join(run, "small.failed");
  let mine = false;
  try {
    mkdirSync(join(run, "small.lock"));
    mine = true;
  } catch {
    // Somebody else builds it.
  }
  if (mine) {
    try {
      const dir = mkdtempSync(join(layout.base, layout.prefix));
      const root = join(dir, layout.folder);
      await buildFixtureHome(root);
      settleDatabases(root);
      indexPaths(dir, root);
      const pending = join(run, "small.pending");
      writeFileSync(pending, dir);
      renameSync(pending, ready);
    } catch (error) {
      writeFileSync(failed, String(error));
      throw error;
    }
  }
  await until(() => {
    if (existsSync(failed))
      throw new Error(
        `the fixture template failed: ${readFileSync(failed, "utf8")}`,
      );
    return existsSync(ready);
  });
  return readFileSync(ready, "utf8");
}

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
function indexPaths(dir: string, root: string): void {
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

/** Fixes the copied registry, state, worktrees and manifest to use the copy's paths. */
function movePaths(template: string, dir: string, layout: Layout): void {
  const root = join(dir, layout.folder);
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
        const folder = join(home, "plugins", area, plugin);
        if (existsSync(join(folder, `${oldId}.json`)))
          renameSync(join(folder, `${oldId}.json`), join(folder, `${id}.json`));
      }
  }
}

const namesIn = (folder: string): string[] =>
  existsSync(folder) ? readdirSync(folder) : [];

/** A fixture home of its own, made by copying the run's template. */
export async function copyFixture(
  options: FixtureOptions,
  layout: Layout = serverLayout,
): Promise<FixtureCopy> {
  const run = process.env["OFS_FIXTURE_RUN"];
  const template = run ? await templateOf(run, layout) : undefined;
  const dir = mkdtempSync(join(layout.base, layout.prefix));
  const root = join(dir, layout.folder);
  try {
    const manifest = await buildFixtureHome(
      root,
      options,
      template === undefined
        ? undefined
        : (destination) => {
            cpSync(join(template, layout.folder), destination, {
              recursive: true,
            });
            movePaths(template, dir, layout);
            const copy: FixtureManifest = JSON.parse(
              readFileSync(join(destination, "fixture.json"), "utf8"),
            );
            return copy;
          },
    );
    return { dir, manifest };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
