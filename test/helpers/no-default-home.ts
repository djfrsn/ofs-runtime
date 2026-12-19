/**
 * Runs before every test file. The default `$OFS_HOME` (`~/.ofs`) of the machine is a person's
 * real record and tests never touch it: each test file gets a throwaway home directory, so a test
 * that forgets to set `OFS_HOME` lands there, and then fails here.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect } from "vitest";

// Playwright finds its downloaded browsers under the home directory: keep that pointed at the real
// one (browser tests with OFS_UI_BROWSER=chromium, as in CI).
if (!process.env["PLAYWRIGHT_BROWSERS_PATH"]) {
  const realHome = homedir();
  process.env["PLAYWRIGHT_BROWSERS_PATH"] =
    process.platform === "darwin"
      ? join(realHome, "Library", "Caches", "ms-playwright")
      : process.platform === "win32"
        ? join(
            process.env["LOCALAPPDATA"] ?? join(realHome, "AppData", "Local"),
            "ms-playwright",
          )
        : join(
            process.env["XDG_CACHE_HOME"] ?? join(realHome, ".cache"),
            "ms-playwright",
          );
}

const fakeHome = mkdtempSync(join(tmpdir(), "ofs-test-userhome-"));
process.env["HOME"] = fakeHome;
process.env["USERPROFILE"] = fakeHome;

afterAll(() => {
  const used = existsSync(join(fakeHome, ".ofs"));
  rmSync(fakeHome, { recursive: true, force: true });
  expect(
    used,
    "a test resolved the default $OFS_HOME (~/.ofs); give it a scratch OFS_HOME",
  ).toBe(false);
});
