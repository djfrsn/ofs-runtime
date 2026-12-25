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
 * How a copy gets its own paths is in `test/helpers/home-copy.ts`. Nothing is shared between copies:
 * a test may change its fixture as it likes.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  makeFixtureHome,
  type FixtureManifest,
  type FixtureOptions,
} from "../../src/ui/fixture/make-fixture-home.js";
import { copyTemplate, settleTemplate } from "../helpers/home-copy.js";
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
      await buildFixtureHome(join(dir, layout.folder));
      settleTemplate(dir, layout.folder);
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

/** A fixture home of its own, made by copying the run's template. */
export async function copyFixture(
  options: FixtureOptions,
  layout: Layout = serverLayout,
): Promise<FixtureCopy> {
  const run = process.env["OFS_FIXTURE_RUN"];
  const template = run ? await templateOf(run, layout) : undefined;
  const dir = mkdtempSync(join(layout.base, layout.prefix));
  try {
    const manifest = await buildFixtureHome(
      join(dir, layout.folder),
      options,
      template === undefined
        ? undefined
        : (destination) => {
            copyTemplate(template, dir, layout.folder);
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
