// Runs again what failed in this repository's landing check, and what the check had not reached: the
// factory's `LAND_RECHECK` (docs/delivery.md, "When the landing check fails"). `direct.mjs` runs it
// in the temporary worktree of the check, which it puts to one commit after another.
//
//   LAND_RECHECK_OUTPUT   the file with the whole output of the run that failed
//   LAND_RECHECK_ON       which run this is: `change` (the default), `base`, `part` or `rest`
//
// The check is `npm run check`, a chain that stops at its first failure, and npm prints the name
// and the command of each script it starts. So the output says which part failed, in this package
// or in `app/`, and the parts after it have not run.
//
//   change   on the commit that failed. Tests failed: runs their files alone, and its last line
//            names what was flaky. An install or a build before the check failed: installs again.
//            Another part failed (a type error, a pin, the formatter): fails at once, since the same
//            files give the same answer. The tests failed and name no file, as for the coverage: ends
//            with 90, because only the whole part could tell.
//   base     on the base's tip: brings the packages and the build in line, then runs the files that
//            failed or, when no test did, the part, less what is not there on that commit
//   part     the same, on a commit with some of the changes
//   rest     every part after the one that failed. The tests do not run a second time for their
//            coverage, which a run with a failed test does not measure: CI on main measures it.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

/** The part that runs the tests, in each package. */
const TESTS = "test:coverage";
/** The exit code that says that what failed cannot be run without the whole part. */
const NOT_ALONE = 90;
/** What a run of the parts that were left prints first, with those parts: its own output can fail too. */
const GOES_ON = "recheck goes on with: ";
/**
 * Says which commit the installed packages are of, and whether the build is. It is in the folder that
 * an install empties, so it never outlives what it speaks of.
 */
const MARK = join("node_modules", ".land-recheck.json");
/** What an install reads, in the package of a folder. */
const packagesOf = (dir) => new RegExp(`^${dir}(package(-lock)?\\.json|\\.npmrc)$`);
/** What `npm run build` reads. */
const BUILT = /^((src|app|scripts)\/|tsconfig[^/]*\.json$)/;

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
 * counts, so a test that prints a line like npm's changes nothing. When the check was never reached
 * no part failed, and all of it is left.
 */
function whereItFailed(lines) {
  let failed;
  let rest = [{ dir: ".", script: "check" }];
  /** The folder whose own chain starts next. */
  let opens = ".";
  const scripts = started(lines);
  const goesOn = lines.findIndex((line) => line.startsWith(GOES_ON));
  if (goesOn !== -1 && !(scripts[0]?.from < goesOn)) {
    rest = JSON.parse(lines[goesOn].slice(GOES_ON.length));
    opens = undefined;
  }
  for (const { script, command, from } of scripts) {
    if (opens !== undefined && script === "check") {
      const dir = opens;
      if (dir === ".") rest = [];
      rest = [...partsOf(command).map((part) => ({ dir, script: part })), ...rest];
      opens = undefined;
    } else if (opens === undefined && script === rest[0]?.script) {
      failed = { ...rest[0], from };
      rest = rest.slice(1);
      opens = /^npm --prefix (\S+) run check$/.exec(command)?.[1];
    }
  }
  return { failed, rest };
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

const git = (...args) => {
  const run = spawnSync("git", args, { encoding: "utf8" });
  return run.status === 0 ? run.stdout.trim() : undefined;
};

const head = () => git("rev-parse", "--verify", "HEAD");
const mark = (commit, built) => {
  if (commit && existsSync("node_modules"))
    writeFileSync(MARK, JSON.stringify({ commit, built }));
};

/**
 * Brings the packages and the build in line with the commit that is checked out, and does only what
 * the files that differ since the last time ask for. What failed, or nothing.
 */
function prepare() {
  const now = head();
  const was = existsSync(MARK) ? JSON.parse(readFileSync(MARK, "utf8")) : undefined;
  const changed =
    was && now && git("diff", "--name-only", "--no-renames", was.commit, now)?.split("\n");
  const differs = (paths) => changed === undefined || changed.some((path) => paths.test(path));
  const install = (dir) =>
    npm(dir, ["ci", "--no-audit", "--no-fund"]) ? undefined : `npm ci failed in ${dir}`;
  rmSync(MARK, { force: true });
  if (differs(packagesOf("app/"))) {
    const failed = install("app");
    if (failed) return failed;
  }
  const packages = differs(packagesOf(""));
  if (packages || !was.built || differs(BUILT)) {
    // A file whose source is not in this commit must not stay.
    rmSync("dist", { recursive: true, force: true });
    if (!packages) mark(now, false);
    // The root's install builds, the page too.
    const failed = packages
      ? install(".")
      : npm(".", ["run", "build"])
        ? undefined
        : "npm run build failed in .";
    if (failed) return failed;
  }
  mark(now, true);
  return undefined;
}

/** Runs the files of the failed tests alone, those that are there: what failed, or nothing. */
function alone(dir, files) {
  const there = files.filter((file) => existsSync(join(dir, file)));
  if (there.length === 0 || npm(dir, ["run", "test", "--", ...there])) return undefined;
  return `run alone, these failed: ${there.map((file) => pathOf(dir, file)).join(", ")}`;
}

/** Runs the parts one after the other, those that are there: what failed, or nothing. */
function runParts(parts) {
  const failed = parts.filter(has).find(({ dir, script }) => !npm(dir, ["run", script]));
  return failed && `npm run ${failed.script} failed in ${failed.dir}`;
}

/** On the commit that failed: the exit code, and the last line. */
function onChange(failed, files) {
  if (failed === undefined) {
    const again = prepare();
    return again === undefined
      ? { code: 0, flaky: "the install or the build before the check" }
      : { code: 1, said: again };
  }
  // The check got past its installs, so they are this commit's.
  mark(head(), true);
  if (files.length === 0)
    return {
      code: failed.script === TESTS ? NOT_ALONE : 1,
      said: `npm run ${failed.script} in ${failed.dir} failed and names no failed test: nothing was run again`,
    };
  const again = alone(failed.dir, files);
  return again === undefined
    ? { code: 0, flaky: files.map((file) => pathOf(failed.dir, file)).join(", ") }
    : { code: 1, said: again };
}

function recheck(env) {
  if (!env.LAND_RECHECK_OUTPUT)
    throw new Error("LAND_RECHECK_OUTPUT is not set; run this as the LAND_RECHECK of a landing");
  const on = env.LAND_RECHECK_ON || "change";
  if (!["change", "base", "part", "rest"].includes(on))
    throw new Error(`LAND_RECHECK_ON is ${on}; it is change, base, part or rest`);
  const text = stripVTControlCharacters(readFileSync(env.LAND_RECHECK_OUTPUT, "utf8"));
  const lines = text.split(/\r?\n/);
  const { failed, rest } = whereItFailed(lines);
  const files = failed?.script === TESTS ? failedFiles(lines.slice(failed.from)) : [];
  if (on === "change") return onChange(failed, files);
  let again;
  if (on === "rest") {
    // Written at once, before npm's own output. The whole check says by itself what it runs.
    if (failed) writeSync(1, `${GOES_ON}${JSON.stringify(rest)}\n`);
    again = runParts(rest);
  } else {
    again = prepare();
    if (again === undefined && failed)
      again = files.length > 0 ? alone(failed.dir, files) : runParts([failed]);
  }
  return again === undefined
    ? { code: 0, said: on === "rest" ? "the rest of the check passes" : "what failed passes here" }
    : { code: 1, said: again };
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
