// @module-tag protection
/**
 * `factory/land/recheck.mjs`, this factory's `LAND_RECHECK`: which parts of `npm run check` it
 * runs for a given output of a failed check. A stand-in for npm on the `PATH` writes down what it
 * is asked for; the chains in the outputs are the ones of this repository's own packages.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = join(ROOT, "factory/land/recheck.mjs");
const Package = z.object({ scripts: z.record(z.string(), z.string()) });
const scriptsOf = (dir: string) =>
  Package.parse(
    JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8")),
  ).scripts;

let dir = "";
beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-recheck-")));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** What npm prints when it starts a script of the package in `at`. */
function starts(at: string, script: string): string {
  const name = at === "." ? "ofs-runtime@0.2.8 " : "";
  return `\n> ${name}${script}\n> ${scriptsOf(at)[script]}\n\n`;
}

/** The output of `npm run check` in `at` up to its part `last`, which prints `said`. */
function output(at: string, last: string, said: string): string {
  const parts = (scriptsOf(at)["check"] ?? "")
    .split(" && ")
    .map((part) => part.replace("npm run ", ""));
  const until = parts.slice(0, parts.indexOf(last) + 1);
  return (
    [starts(at, "check"), ...until.map((part) => starts(at, part))].join(
      "fine\n",
    ) + said
  );
}

/** The output of the root's check up to `check:app`, whose own check stops at its tests. */
const outputInside = (said: string): string =>
  output(".", "check:app", "") + output("app", "test:coverage", said);

/**
 * What vitest prints for a failed test, and in `TWO` for a file that does not load as well. In
 * `COLOURED` the same two as vitest 5.1.2 prints them with colours: the project has no bars.
 */
const COLOURED = `\u001B[41m\u001B[1m FAIL \u001B[22m\u001B[49m \u001B[30m\u001B[43m suite \u001B[49m\u001B[39m test/a.test.ts\u001B[2m > \u001B[22mg\u001B[2m > \u001B[22mreads test/c.test.ts
\u001B[41m\u001B[1m FAIL \u001B[22m\u001B[49m \u001B[30m\u001B[42m suite \u001B[49m\u001B[39m test/b.test.ts\u001B[2m [ test/b.test.ts ]\u001B[22m
`;
const fail = (file: string) =>
  `⎯⎯ Failed Tests 1 ⎯⎯\n\n FAIL  |suite| ${file} > a greeting > is polite\nAssertionError: no\n ❯ ${file}:1:1\n`;
const TWO = `${fail("test/a.test.ts")} \u001B[41m FAIL \u001B[49m test/b.test.ts [ test/b.test.ts ]\nError: no\n`;

/**
 * Runs the script in a worktree with these files, on the output, with a stand-in for npm that
 * fails for the call `failing`. The calls are `<folder>: <arguments>`.
 */
function recheck(
  printed: string,
  options: {
    on?: string;
    files?: string[];
    failing?: string;
    before?: (work: string) => void;
  } = {},
) {
  const work = join(dir, "work");
  const bin = join(dir, "bin");
  const calls = join(dir, "calls");
  mkdirSync(join(work, "test"), { recursive: true });
  mkdirSync(bin, { recursive: true });
  for (const at of [".", "app"]) {
    mkdirSync(join(work, at, "src"), { recursive: true });
    writeFileSync(
      join(work, at, "package.json"),
      JSON.stringify({ scripts: scriptsOf(at) }),
    );
  }
  for (const file of options.files ?? []) writeFileSync(join(work, file), "");
  options.before?.(work);
  const npm = join(bin, "npm.cjs");
  writeFileSync(
    npm,
    `const { basename, relative } = require("node:path");
     const at = relative(${JSON.stringify(work)}, process.cwd()) || ".";
     const call = at + ": " + process.argv.slice(2).join(" ");
     require("node:fs").appendFileSync(${JSON.stringify(calls)}, call + "\\n");
     process.exit(call === ${JSON.stringify(options.failing ?? "")} ? 1 : 0);`,
  );
  // One for `sh` and one for `cmd.exe`.
  writeFileSync(join(bin, "npm"), `#!/bin/sh\nexec node "${npm}" "$@"\n`);
  chmodSync(join(bin, "npm"), 0o755);
  writeFileSync(join(bin, "npm.cmd"), `@node "${npm}" %*\r\n`);
  writeFileSync(calls, "");
  writeFileSync(join(dir, "output"), printed);
  const path = `${bin}${delimiter}${process.env["PATH"] ?? ""}`;
  const ran = spawnSync(process.execPath, [SCRIPT], {
    cwd: work,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: path,
      Path: path,
      LAND_RECHECK_OUTPUT: join(dir, "output"),
      LAND_RECHECK_ON: options.on ?? "change",
    },
  });
  return {
    code: ran.status,
    last: ran.stdout.trim().split("\n").at(-1),
    out: ran.stdout,
    err: ran.stderr,
    calls: readFileSync(calls, "utf8").split("\n").filter(Boolean),
  };
}

const FILES = ["test/a.test.ts", "test/b.test.ts"];
const ALONE = ".: run test -- test/a.test.ts test/b.test.ts";
const LATER = [".: run test:floor", ".: run check:app"];
const INSTALLS = ["app", "."].map((at) => `${at}: ci --no-audit --no-fund`);

describe("recheck.mjs with the change", () => {
  it("runs only the files that failed, alone", () => {
    for (const said of [TWO, COLOURED]) {
      const ran = recheck(output(".", "test:coverage", said), { files: FILES });
      expect(ran.code, ran.err).toBe(0);
      expect(ran.calls).toEqual([ALONE]);
      expect(ran.last).toBe("flaky: test/a.test.ts, test/b.test.ts");
    }
  });

  it("fails when they fail again", () => {
    const printed = output(".", "test:coverage", TWO);
    const alone = recheck(printed, { files: FILES, failing: ALONE });
    expect(alone.code).toBe(1);
    expect(alone.calls).toEqual([ALONE]);
    expect(alone.last).toContain("test/a.test.ts, test/b.test.ts");
  });

  it("follows the check into app/", () => {
    for (const said of [
      fail("src/x.test.tsx"),
      // An error no test caught is named another way than a failed test.
      'This error originated in "src/x.test.tsx" test file. It doesn\'t mean\n',
    ]) {
      const ran = recheck(outputInside(said), {
        files: ["app/src/x.test.tsx"],
      });
      expect(ran.code, ran.err).toBe(0);
      expect(ran.calls).toEqual(["app: run test -- src/x.test.tsx"]);
      expect(ran.last).toBe("flaky: app/src/x.test.tsx");
      expect(recheck(outputInside(said), { on: "rest" }).calls).toEqual([
        "app: run test:floor",
        "app: run build",
      ]);
    }
  });

  it("fails and runs nothing when the output names no failed test", () => {
    for (const [printed, code] of [
      [output(".", "typecheck", "src/a.ts(1,1): error TS2322: no\n"), 1],
      // Only the whole suite could tell: the landing then checks fewer changes.
      [output(".", "test:coverage", "ERROR: Coverage for lines (89%)\n"), 90],
      // The floor runs wrong fixtures: a test's name there is no failed test of the suite.
      [output(".", "test:floor", fail("test/a.test.ts")), 1],
    ] as const) {
      const ran = recheck(printed, { files: FILES });
      expect(ran.code).toBe(code);
      expect(ran.calls).toEqual([]);
      expect(ran.last).toContain("nothing was run again");
    }
  });

  it("installs again when the check was never reached, and then runs all of it", () => {
    const printed = "npm error code E404\n";
    const passes = recheck(printed);
    expect(passes.code, passes.err).toBe(0);
    expect(passes.calls).toEqual(INSTALLS);
    expect(passes.last).toContain("flaky: the install");
    expect(recheck(printed, { on: "rest" }).calls).toEqual([".: run check"]);
    expect(recheck(printed, { failing: INSTALLS[1] ?? "" }).code).toBe(1);
  });
});

describe("recheck.mjs for the rest of the check", () => {
  it("runs every part after the failed one, up to one that fails", () => {
    const printed = output(".", "test:coverage", TWO);
    const passes = recheck(printed, { on: "rest" });
    expect(passes.code, passes.err).toBe(0);
    expect(passes.calls).toEqual(LATER);
    const fails = recheck(printed, { on: "rest", failing: LATER[0] ?? "" });
    expect(fails.code).toBe(1);
    expect(fails.calls).toEqual(LATER.slice(0, 1));
  });

  it("prints what the next look needs to find a failure in it", () => {
    // The formatter failed; the tests were in the rest, and one of them fails there.
    const first = recheck(output(".", "format:check", "no\n"), { on: "rest" });
    const printed =
      first.out.split("\n").slice(0, 1).join("") +
      starts(".", "pins") +
      starts(".", "test:coverage") +
      fail("test/a.test.ts");
    const files = { files: FILES };
    expect(recheck(printed, files).last).toBe("flaky: test/a.test.ts");
    expect(recheck(printed, { on: "rest" }).calls).toEqual(LATER);
  });
});

describe("recheck.mjs on another commit", () => {
  it("installs, then runs the files that this commit has", () => {
    const ran = recheck(output(".", "test:coverage", TWO), {
      on: "base",
      files: ["test/a.test.ts"],
    });
    expect(ran.code, ran.err).toBe(0);
    expect(ran.calls).toEqual([...INSTALLS, ".: run test -- test/a.test.ts"]);
  });

  it("installs and builds only for what differs from the last commit", () => {
    const work = join(dir, "work");
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
        {
          cwd: work,
          stdio: "pipe",
        },
      );
    const printed = output(".", "test:coverage", TWO);
    const commit = (file: string) => () => {
      writeFileSync(join(work, file), `${file}\n`);
      git("add", "-A");
      git("commit", "-q", "-m", file);
    };
    const start = () => {
      git("init", "-q");
      mkdirSync(join(work, "node_modules"));
      writeFileSync(join(work, ".gitignore"), "node_modules\n");
      commit("README.md")();
    };
    // The check installed the packages of the commit it failed on.
    recheck(printed, { files: FILES, before: start });
    const part = (file: string, failing = "") =>
      recheck(printed, {
        on: "part",
        files: FILES,
        failing,
        before: commit(file),
      }).calls;
    expect(part("test/c.test.ts")).toEqual([ALONE]);
    const BUILD = ".: run build";
    expect(part("src/a.ts", BUILD)).toEqual([BUILD]);
    // What was not built is built at the next commit, whatever that changes.
    expect(part("test/d.test.ts")).toEqual([BUILD, ALONE]);
    expect(part("app/package-lock.json")).toEqual([INSTALLS[0], BUILD, ALONE]);
    expect(part("package-lock.json")).toEqual([INSTALLS[1], ALONE]);
  });

  it("runs the part that failed when no test did, so a type error is known to be the change's", () => {
    const printed = output(".", "typecheck", "error TS2322\n");
    const passes = recheck(printed, { on: "base" });
    expect(passes.code, passes.err).toBe(0);
    expect(passes.calls).toEqual([...INSTALLS, ".: run typecheck"]);
    const fails = recheck(printed, {
      on: "base",
      failing: ".: run typecheck",
    });
    expect(fails.code).toBe(1);
    // An install failed: whether this commit installs is all there is to ask.
    expect(recheck("npm error\n", { on: "base" }).calls).toEqual(INSTALLS);
  });
});
