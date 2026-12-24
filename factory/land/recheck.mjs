// Runs again what failed in this repository's landing check: the factory's `LAND_RECHECK`
// (docs/delivery.md, "When the landing check fails"). `direct.mjs` runs it in a temporary
// worktree, first with the change and then, when that fails, on the base's tip without it.
//
//   LAND_RECHECK_OUTPUT   the file with the whole output of the failed check
//   LAND_RECHECK_ON       `change` (the default) or `base`: which of the two this run is
//
// The check is `npm run check`, a chain that stops at its first failure, and npm prints the name
// and the command of each script it starts. So the output says which part failed, in this package
// or in `ui/` and `app/`, and the parts after it have not run. With the change:
//
// - tests failed: runs their files alone, then the part they failed in once more, because a run
//   with a failed test measures no coverage, then every part after it. When this script ends with
//   0, every part of the check has passed on the commit. Its last line names what was flaky.
// - anything else failed (a type error, a pin, the formatter, an install): runs nothing and fails.
//
// On the base's tip it installs the packages and runs the same, less the files and the parts that
// the base does not have. Where nothing is run again with the change, it runs the part that
// failed: only a run can say whether the base fails it too.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

/** The part that runs the tests, in each package. */
const TESTS = "test:coverage";
/** In the order the check installs them: the root's install builds both pages. */
const PACKAGES = ["ui", "app", "."];

/** The scripts a chain of `npm run <script>` names. */
const partsOf = (command) =>
  command.split(" && ").map((part) => /^npm run (\S+)$/.exec(part)?.[1] ?? part);

/** Every script npm said it started, in order: its command, and the line its output starts at. */
function started(lines) {
  return lines.flatMap((line, at) => {
    const script = /^> (?:\S+ )?(\S+)$/.exec(line)?.[1];
    const command = /^> (.+)$/.exec(lines[at + 1] ?? "")?.[1];
    return script && command ? [{ script, command, from: at + 2 }] : [];
  });
}

/**
 * Follows the chain through the output: the part that started last, which is the one that failed,
 * and the parts after it, each with the folder of its package. Only the part the chain has next
 * counts, so a test that prints a line like npm's changes nothing. Nothing when the check was
 * never reached.
 */
function whereItFailed(lines) {
  let failed;
  let rest = [];
  /** The folder whose own chain starts next. */
  let opens = ".";
  for (const { script, command, from } of started(lines)) {
    if (opens !== undefined && script === "check") {
      const dir = opens;
      rest = [...partsOf(command).map((part) => ({ dir, script: part })), ...rest];
      opens = undefined;
    } else if (opens === undefined && script === rest[0]?.script) {
      failed = { ...rest[0], from };
      rest = rest.slice(1);
      opens = /^npm --prefix (\S+) run check$/.exec(command)?.[1];
    }
  }
  return failed && { failed, rest };
}

/**
 * The files with a failed test, or with an error no test caught, as vitest names them. The name
 * of the project comes before the file, as `|suite|` or, in an output with colours, as `suite`:
 * the file is the first word that is a test file's path.
 */
function failedFiles(lines) {
  const named = lines.flatMap((line) => {
    const file =
      /^\s*FAIL\s.*?(\S+\.test\.[cm]?[jt]sx?)(?=\s|$)/.exec(line)?.[1] ??
      /^This error originated in "([^"]+)" test file/.exec(line)?.[1];
    return file ? [file] : [];
  });
  // They become words of a command. This repository has no test file with another character.
  return [...new Set(named)].filter((file) => /^\w[\w./@-]*$/.test(file));
}

/** Runs npm in `dir`, its output in this script's: whether it passed. */
function npm(dir, args) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith("LAND_")) delete env[name];
  const run = spawnSync("npm", args, {
    cwd: dir,
    env,
    stdio: "inherit",
    // npm is a `.cmd` file on Windows, which only a shell starts.
    shell: process.platform === "win32",
  });
  return run.status === 0;
}

const pathOf = (dir, file) => (dir === "." ? file : `${dir}/${file}`);

/** Whether the package in `dir` has this script. */
const has = ({ dir, script }) =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).scripts?.[script] !== undefined;

/** Runs what is to be run: what failed, as a sentence, or nothing when all of it passed. */
function rerun({ failed, rest, files, onBase }) {
  const there = files.filter((file) => existsSync(join(failed.dir, file)));
  if (there.length > 0 && !npm(failed.dir, ["run", "test", "--", ...there]))
    return `run alone, these failed: ${there.map((file) => pathOf(failed.dir, file)).join(", ")}`;
  for (const step of files.length > 0 ? [failed, ...rest] : [failed]) {
    if (onBase && !has(step)) continue;
    if (!npm(step.dir, ["run", step.script]))
      return `npm run ${step.script} failed in ${step.dir}`;
  }
  return undefined;
}

/** What failed, or what was flaky: the exit code and the last line. */
function recheck(env) {
  if (!env.LAND_RECHECK_OUTPUT)
    throw new Error("LAND_RECHECK_OUTPUT is not set; run this as the LAND_RECHECK of a landing");
  const onBase = env.LAND_RECHECK_ON === "base";
  const text = stripVTControlCharacters(readFileSync(env.LAND_RECHECK_OUTPUT, "utf8"));
  const lines = text.split(/\r?\n/);
  const where = whereItFailed(lines);
  const failed = where?.failed;
  const files = failed?.script === TESTS ? failedFiles(lines.slice(failed.from)) : [];
  if (files.length === 0 && !onBase) {
    const part = failed ? `npm run ${failed.script} in ${failed.dir}` : "a step before the check";
    return { code: 1, said: `${part} failed and names no failed test: nothing was run again` };
  }
  if (onBase)
    for (const dir of PACKAGES)
      if (!npm(dir, ["ci", "--no-audit", "--no-fund"]))
        return { code: 1, said: `npm ci failed in ${dir}` };
  const again = failed && rerun({ ...where, files, onBase });
  if (again !== undefined) return { code: 1, said: again };
  if (onBase) return { code: 0, said: "the base passes what failed with the change" };
  return { code: 0, flaky: files.map((file) => pathOf(failed.dir, file)).join(", ") };
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href)
  try {
    const { code, said, flaky } = recheck(process.env);
    process.stdout.write(flaky ? `flaky: ${flaky}\n` : `recheck: ${said}\n`);
    process.exitCode = code;
  } catch (error) {
    process.stderr.write(`recheck: ${error.message}\n`);
    process.exitCode = 1;
  }
