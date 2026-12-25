/**
 * Runs before every test file. The default `$OFS_HOME` (`~/.ofs`) of the machine is a person's
 * real record and tests never touch it: each test file gets a throwaway home directory, so a test
 * that forgets to set `OFS_HOME` lands there, and then fails here. An `OFS_HOME` from around the
 * suite would lead it past this folder, so it is removed first, with the other variables the
 * runtime gives the commands it runs (`runner-env.ts`).
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect } from "vitest";
import { clearRunnerVariables } from "./runner-env.js";

clearRunnerVariables(process.env);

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

/**
 * The variables that say which agent a machine is set up for (`harnessVariables`, written out so
 * that this file loads no runtime module; `test/harness/choose-harness.test.ts` keeps the list in
 * step). A test process starts as a machine nobody set up, whatever the shell that ran it holds;
 * the tests on real agents (`vitest.real.config.ts`) do not load this file and keep theirs.
 */
export const HARNESS_VARIABLES: readonly string[] = [
  "OFS_DEFAULT_HARNESS",
  "OFS_HARNESSES",
  "OFS_ENV_FILE_NAMES",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CODEX_API_KEY",
  "OPENAI_API_KEY",
  "OFS_USE_OPENCODE",
  "OFS_CLAUDE_CODE_MODEL",
  "OFS_CODEX_MODEL",
  "OFS_OPENCODE_MODEL",
  "OFS_ANTIGRAVITY_MODEL",
];
for (const name of HARNESS_VARIABLES) delete process.env[name];

const fakeHome = mkdtempSync(join(tmpdir(), "ofs-test-userhome-"));
process.env["HOME"] = fakeHome;
process.env["USERPROFILE"] = fakeHome;
// The fake home hides the person's git configuration, but not the machine's: Git for Windows
// sets core.autocrlf=true there, and checkouts would then hold CRLF where the tests wrote LF.
// The tests keep line endings as committed on every machine.
// `git commit`, and the receiving side of `git push`, end by starting `git maintenance run --auto
// --detach`: it outlives the command and creates and removes files in `.git/objects`, while a
// test already copies or removes that repository. Set here and not with `-c`, because a push does
// not pass `-c` on to the repository it writes to.
// A repository of a test is gone when the test ends: git need not wait until the disk has it
// (`core.fsync`), nor write its sample hooks into each one, which every copy then copies.
// No git of a test reaches a network: the runner fetches the target of a failed task by itself
// (`resolve.fetchMinutes`), and the checkouts of the tests name forges that are not theirs.
const network = ["ssh", "https", "http", "git"]
  .map((name) => `[protocol "${name}"]\n\tallow = never\n`)
  .join("");
writeFileSync(
  join(fakeHome, ".gitconfig"),
  `[core]\n\tautocrlf = false\n\tfsync = none\n[init]\n\ttemplateDir =\n[maintenance]\n\tauto = false\n${network}`,
);

afterAll(() => {
  const used = existsSync(join(fakeHome, ".ofs"));
  rmSync(fakeHome, { recursive: true, force: true });
  expect(
    used,
    "a test resolved the default $OFS_HOME (~/.ofs); give it a scratch OFS_HOME",
  ).toBe(false);
});
