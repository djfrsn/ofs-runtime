/**
 * `factory/land/recheck.mjs`, this factory's `LAND_RECHECK`: which parts of `npm run check` it
 * runs for a given output of a failed check. A stand-in for npm on the `PATH` writes down what it
 * is asked for; the chains in the outputs are the ones of this repository's own packages.
 */
import { spawnSync } from "node:child_process";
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

/** The output of the root's check up to `check:<at>`, whose own check stops at its tests. */
function outputInside(at: "ui" | "app", said: string): string {
  const inside = output(at, "test:coverage", said);
  if (at === "ui") return output(".", "check:ui", "") + inside;
  const [before = "", after = ""] = output(".", "check:app", "").split(
    starts(".", "check:app"),
  );
  const passed = output("ui", "build", "fine\n");
  return [before, passed, starts(".", "check:app"), after, inside].join("");
}

/**
 * What vitest prints for a failed test, and in `TWO` for a file that does not load as well. In
 * `COLOURED` the same two as vitest 5.1.2 prints them with colours: the project has no bars.
 */
const COLOURED = `\u001B[41m\u001B[1m FAIL \u001B[22m\u001B[49m \u001B[30m\u001B[43m suite \u001B[49m\u001B[39m test/a.test.ts\u001B[2m > \u001B[22mg\u001B[2m > \u001B[22mreads test/c.test.ts
\u001B[41m\u001B[1m FAIL \u001B[22m\u001B[49m \u001B[30m\u001B[42m next-server \u001B[49m\u001B[39m test/b.test.ts\u001B[2m [ test/b.test.ts ]\u001B[22m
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
  options: { on?: string; files?: string[]; failing?: string } = {},
) {
  const work = join(dir, "work");
  const bin = join(dir, "bin");
  const calls = join(dir, "calls");
  mkdirSync(join(work, "test"), { recursive: true });
  mkdirSync(bin, { recursive: true });
  for (const at of [".", "ui", "app"]) {
    mkdirSync(join(work, at, "src"), { recursive: true });
    writeFileSync(
      join(work, at, "package.json"),
      JSON.stringify({ scripts: scriptsOf(at) }),
    );
  }
  for (const file of options.files ?? []) writeFileSync(join(work, file), "");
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
    err: ran.stderr,
    calls: readFileSync(calls, "utf8").split("\n").filter(Boolean),
  };
}

const FILES = ["test/a.test.ts", "test/b.test.ts"];
const ALONE = ".: run test -- test/a.test.ts test/b.test.ts";
const LATER = [
  ".: run test:coverage",
  ".: run test:floor",
  ".: run check:ui",
  ".: run check:app",
];
const INSTALLS = ["ui", "app", "."].map(
  (at) => `${at}: ci --no-audit --no-fund`,
);

describe("recheck.mjs with the change", () => {
  it("runs the files that failed alone, then every part the check had not passed", () => {
    for (const said of [TWO, COLOURED]) {
      const ran = recheck(output(".", "test:coverage", said), { files: FILES });
      expect(ran.code, ran.err).toBe(0);
      expect(ran.calls).toEqual([ALONE, ...LATER]);
      expect(ran.last).toBe("flaky: test/a.test.ts, test/b.test.ts");
    }
  });

  it("stops at the first of them that fails", () => {
    const printed = output(".", "test:coverage", TWO);
    const alone = recheck(printed, { files: FILES, failing: ALONE });
    expect(alone.code).toBe(1);
    expect(alone.calls).toEqual([ALONE]);
    expect(alone.last).toContain("test/a.test.ts, test/b.test.ts");
    const later = recheck(printed, {
      files: FILES,
      failing: ".: run check:ui",
    });
    expect(later.code).toBe(1);
    expect(later.calls).toEqual([ALONE, ...LATER.slice(0, 3)]);
    expect(later.last).toBe("recheck: npm run check:ui failed in .");
  });

  it("follows the check into ui/ and app/", () => {
    for (const [at, rest] of [
      ["ui", [".: run check:app"]],
      ["app", []],
    ] as const) {
      // An error no test caught is named another way than a failed test.
      const said =
        at === "ui"
          ? fail("src/x.test.tsx")
          : 'This error originated in "src/x.test.tsx" test file. It doesn\'t mean\n';
      const ran = recheck(outputInside(at, said), {
        files: [`${at}/src/x.test.tsx`],
      });
      expect(ran.code, ran.err).toBe(0);
      expect(ran.calls).toEqual([
        `${at}: run test -- src/x.test.tsx`,
        `${at}: run test:coverage`,
        `${at}: run test:floor`,
        `${at}: run build`,
        ...rest,
      ]);
      expect(ran.last).toBe(`flaky: ${at}/src/x.test.tsx`);
    }
  });

  it("fails and runs nothing when the output names no failed test", () => {
    for (const printed of [
      output(".", "typecheck", "src/a.ts(1,1): error TS2322: no\n"),
      output(".", "test:coverage", "ERROR: Coverage for lines (89%)\n"),
      // The floor runs wrong fixtures: a test's name there is no failed test of the suite.
      output(".", "test:floor", fail("test/a.test.ts")),
      "npm error code E404\n",
      "",
    ]) {
      const ran = recheck(printed, { files: FILES });
      expect(ran.code).toBe(1);
      expect(ran.calls).toEqual([]);
      expect(ran.last).toContain("nothing was run again");
    }
  });
});

describe("recheck.mjs on the base's tip", () => {
  it("installs, then runs the same without the files the base does not have", () => {
    const ran = recheck(output(".", "test:coverage", TWO), {
      on: "base",
      files: ["test/a.test.ts"],
    });
    expect(ran.code, ran.err).toBe(0);
    expect(ran.calls).toEqual([
      ...INSTALLS,
      ".: run test -- test/a.test.ts",
      ...LATER,
    ]);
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
    // An install failed: whether the base installs is all there is to ask.
    expect(recheck("npm error\n", { on: "base" }).calls).toEqual(INSTALLS);
  });
});
