/**
 * Runs once per test run, before the workers start: makes the folder the run's shared templates
 * live in (`test/ui/fixture-template.ts`) and removes them at the end. Builds nothing itself, so
 * a run that touches no control room test pays nothing. The workers inherit the variable.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default function setup(): () => void {
  const run = mkdtempSync(join(tmpdir(), "ofs-test-run-"));
  process.env["OFS_FIXTURE_RUN"] = run;
  return () => {
    for (const key of ["small", "large"]) {
      const ready = join(run, `${key}.ready`);
      if (existsSync(ready))
        rmSync(readFileSync(ready, "utf8"), { recursive: true, force: true });
    }
    rmSync(run, { recursive: true, force: true });
    delete process.env["OFS_FIXTURE_RUN"];
  };
}
