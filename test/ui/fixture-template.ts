/**
 * The fixture home of the control room's tests, built once per test run and copied per use.
 *
 * Building one runs three factories task by task, with a git repository and a worktree per task:
 * several hundred `git` processes, and a dozen test files used to build their own. Now the first
 * file to ask builds it (under a lock, so the others wait for it), and every file copies it.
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
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parse } from "yaml";
import { factoryId } from "../../src/exec/home.js";
import {
  makeFixtureHome,
  type FixtureManifest,
  type FixtureOptions,
} from "../../src/ui/fixture/make-fixture-home.js";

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

/** Builds the template of `key` under the run folder, or waits for the process that does. */
async function templateOf(
  run: string,
  key: string,
  options: FixtureOptions,
  layout: Layout,
): Promise<string> {
  const ready = join(run, `${key}.ready`);
  const failed = join(run, `${key}.failed`);
  let mine = false;
  try {
    mkdirSync(join(run, `${key}.lock`));
    mine = true;
  } catch {
    // Somebody else builds it.
  }
  if (mine) {
    try {
      const dir = mkdtempSync(join(layout.base, layout.prefix));
      const root = join(dir, layout.folder);
      await makeFixtureHome(root, options);
      settleDatabases(root);
      const pending = join(run, `${key}.pending`);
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

/** Swaps each `[from, to]` (the same length) in every file that holds it. */
function repath(root: string, swaps: Array<[string, string]>): void {
  const pairs = swaps.map(([from, to]) => [Buffer.from(from), Buffer.from(to)]);
  for (const path of files(root)) {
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

/** A fixture home of its own, made by copying the run's template. */
export async function copyFixture(
  options: FixtureOptions,
  layout: Layout = serverLayout,
): Promise<FixtureCopy> {
  const run = process.env["OFS_FIXTURE_RUN"];
  if (run === undefined || run === "") {
    const dir = mkdtempSync(join(layout.base, layout.prefix));
    const manifest = await makeFixtureHome(join(dir, layout.folder), options);
    return { dir, manifest };
  }
  const key = options.large === true ? "large" : "small";
  const template = await templateOf(run, key, options, layout);
  const dir = mkdtempSync(join(layout.base, layout.prefix));
  cpSync(join(template, layout.folder), join(dir, layout.folder), {
    recursive: true,
  });
  // A factory's id holds a hash of its path, and its state lives in a folder of that name.
  const from = basename(template);
  const to = basename(dir);
  const swaps: Array<[string, string]> = [[from, to]];
  const home = join(dir, layout.folder, "home");
  for (const entry of registryOf(home)) {
    const id = factoryId({
      name: entry.name,
      root: entry.path.replace(from, to),
    });
    swaps.push([entry.id, id]);
    renameSync(join(home, "factories", entry.id), join(home, "factories", id));
  }
  repath(join(dir, layout.folder), swaps);
  const manifest: FixtureManifest = JSON.parse(
    readFileSync(join(dir, layout.folder, "fixture.json"), "utf8"),
  );
  return { dir, manifest };
}
