/**
 * Runs once per test run, before the workers start: makes the folder the run's shared templates
 * live in (`test/ui/fixture-template.ts`) and removes them at the end. Builds nothing itself, so
 * a run that touches no control room test pays nothing. The workers inherit the variable.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Apple's /usr/bin/git launches the selected developer tools' Git for every call.
// Keep custom PATH entries ahead of it, including a developer's own Git.
function selectGit(path: string | undefined): void {
  if (process.platform !== "darwin" || !path) return;
  const entries = path.split(":");
  const index = entries.indexOf("/usr/bin");
  if (
    index < 0 ||
    entries.slice(0, index).some((dir) => existsSync(join(dir, "git")))
  )
    return;
  const result = spawnSync("/usr/bin/xcrun", ["--find", "git"], {
    encoding: "utf8",
  });
  if (result.status !== 0) return;
  const git = result.stdout.trim();
  if (!git.endsWith("/bin/git") || !existsSync(git)) return;
  entries.splice(index, 0, dirname(git));
  process.env["PATH"] = entries.join(":");
}

export default function setup(): () => void {
  const run = mkdtempSync(join(tmpdir(), "ofs-test-run-"));
  const path = process.env["PATH"];
  selectGit(path);
  process.env["OFS_FIXTURE_RUN"] = run;
  return () => {
    for (const key of ["small", "large"]) {
      const ready = join(run, `${key}.ready`);
      if (existsSync(ready))
        rmSync(readFileSync(ready, "utf8"), { recursive: true, force: true });
    }
    rmSync(run, { recursive: true, force: true });
    if (path !== undefined) process.env["PATH"] = path;
    delete process.env["OFS_FIXTURE_RUN"];
  };
}
