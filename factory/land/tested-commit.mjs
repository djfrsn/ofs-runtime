// Prints the newest tested commit of main: the newest one whose Linux, Windows and browser runs are
// all green (docs/delivery.md, "After the merge"). The automation `releases` runs it, and
// `node scripts/tested-commit.mjs` does for whoever installs a version.
//
// The record is the forge's own list of runs, read with `gh`. Nothing else is written down, so
// nothing can say another thing. Exit code 1 when there is none among the newest 100 runs, or the
// forge cannot be asked.
import { jobsOf, mainRunsPath, passed, runsAt } from "./runs.mjs";

/** The jobs that gather Linux, Windows and the browser suite (.github/workflows/ci.yml). */
const ALL = ["test", "test-windows", "test-browser"];

/** A run from before the browser suite was part of it is green and says nothing of that suite. */
function saysAll(run) {
  const green = new Set(
    jobsOf(run)
      .filter(({ conclusion }) => conclusion === "success")
      .map(({ name }) => name),
  );
  return ALL.every((name) => green.has(name));
}

try {
  const run = runsAt(mainRunsPath).filter(passed).find(saysAll);
  if (run === undefined)
    throw new Error("none of main's newest 100 runs is green on Linux, Windows and in the browser");
  process.stdout.write(`${run.head_sha}\n`);
} catch (error) {
  process.stderr.write(`tested-commit: ${error.message}\n`);
  process.exitCode = 1;
}
