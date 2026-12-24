/**
 * `guarantees/check.mjs --base <commit>`: the application measured at another commit beside the
 * number now, in a temporary worktree that is gone afterwards however the checker ended
 * (docs/guarantees.md, "The number before").
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import type { JsonObject } from "../../src/model/types.js";

const CHECK = fileURLToPath(
  new URL("../../guarantees/check.mjs", import.meta.url),
);

const Report = z.object({
  base: z.string().optional(),
  findings: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      before: z.number().nullable().optional(),
      beforeReason: z.string().optional(),
      measured: z.number().nullable(),
      pin: z.number().nullable().optional(),
      message: z.string(),
    }),
  ),
  errors: z.array(z.string()),
});

let dir: string;
/** The application, in a folder of its repository that is not the root. */
let app: string;
/** Where the checker makes its temporary worktree. */
let temp: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "guarantees-at-"));
  app = join(dir, "repo", "my app");
  temp = join(dir, "temp");
  mkdirSync(app, { recursive: true });
  mkdirSync(temp);
  git("init", "-q");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function git(...args: string[]): string {
  const as = ["-c", "user.name=test", "-c", "user.email=test@example.invalid"];
  return execFileSync("git", [...as, "-c", "commit.gpgsign=false", ...args], {
    cwd: app,
    encoding: "utf8",
  });
}

const write = (name: string, text: string): void =>
  writeFileSync(join(app, name), text);
const commit = (): void => {
  git("add", "-A");
  git("commit", "-q", "-m", "a state of the application");
};

const node = (script: string): string[] => [process.execPath, "-e", script];
/** A measure that prints what the application's file `number` holds. */
const measure = {
  run: node("console.log(require('fs').readFileSync('number', 'utf8'))"),
  unit: "ms",
};
const budget = {
  id: "speed",
  says: "It is fast.",
  kind: "budget",
  measure,
  max: 50,
};
/** A ratchet held against the number at the base. */
const ratchet = {
  id: "slower",
  says: "It gets no slower.",
  kind: "ratchet",
  direction: "lower",
  pin: "base",
  tolerance: "5%",
  measure,
};
const file = (guarantees: JsonObject[], more: JsonObject = {}): void =>
  write("guarantees.yaml", stringify({ version: 1, ...more, guarantees }));

const env = () => ({ ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp });
function check(...args: string[]) {
  const run = spawnSync(process.execPath, [CHECK, ...args], {
    cwd: app,
    encoding: "utf8",
    env: env(),
  });
  return { code: run.status, out: run.stdout, err: run.stderr };
}
function report(...args: string[]) {
  const { code, out } = check("--json", ...args);
  return { code, ...Report.parse(JSON.parse(out)) };
}

/** Nothing is left of the worktree: no folder, and no entry in the repository. */
function expectGone(): void {
  expect(readdirSync(temp)).toEqual([]);
  expect(git("worktree", "list").trim().split("\n")).toHaveLength(1);
}

describe("--base", () => {
  it("gives the number at the commit beside the number now, and leaves no worktree", () => {
    file([budget]);
    write("number", "41");
    commit();
    write("number", "53");
    const { code, base, findings } = report("--base", "HEAD");
    expect(code).toBe(1);
    expect(base).toBe(git("rev-parse", "HEAD").trim());
    expect(findings).toMatchObject([
      { before: 41, measured: 53, status: "broken" },
    ]);
    expectGone();
    expect(check("--base", "HEAD").out).toContain("Before: 41 ms.");
    // Without it, nothing of it is there.
    const without = check("--json").out;
    expect(without).not.toContain("before");
    expect(without).not.toContain('"base"');
  });

  it("holds a ratchet against the number at the base with its tolerance", () => {
    // Three numbers that were 41, each in a file of its own.
    const names = ["better", "within", "worse"];
    const reads = (name: string) =>
      node(`console.log(require('fs').readFileSync('${name}', 'utf8'))`);
    file(
      names.map((id) => ({
        ...ratchet,
        id,
        measure: { run: reads(id), unit: "ms" },
      })),
    );
    for (const name of names) write(name, "41");
    commit();
    write("better", "30");
    write("within", "42");
    write("worse", "53");
    const { code, findings } = report("--base", "HEAD", "--update-pins");
    expect(code).toBe(1);
    expect(findings.map(({ status, pin }) => [status, pin])).toEqual([
      ["kept", 41],
      ["kept", 41],
      ["broken", 41],
    ]);
    // Better than the base: there is no pin to move, and the file is as it was.
    expect(git("status", "--short", "guarantees.yaml")).toBe("");
    // No base, no limit: it was not checked, which is not a pass.
    const without = report("--only", "within");
    expect(without.code).toBe(2);
    expect(without.findings[0]?.message).toContain("--base was not given");
  });

  it("judges a guarantee that did not exist at the base, and says that it did not", () => {
    write("number", "41");
    commit();
    file([budget, ratchet]);
    write("number", "53");
    const noFile = report("--base", "HEAD");
    expect(noFile.code).toBe(1);
    expect(noFile.findings).toMatchObject([
      { status: "broken", before: null, measured: 53 },
      { status: "kept", before: null, measured: 53, pin: null },
    ]);
    expect(noFile.findings[0]?.beforeReason).toContain("no guarantees.yaml");
    expect(noFile.findings[1]?.message).toContain("first number");

    file([{ ...budget, id: "other" }]);
    commit();
    file([budget]);
    const noId = report("--base", "HEAD").findings[0];
    expect(noId).toMatchObject({ status: "broken", before: null });
    expect(noId?.beforeReason).toContain('has no "speed"');
    expectGone();
  });

  it("judges a guarantee that could not be measured at the base, and gives the reason", () => {
    const failing = { run: node("process.exit(4)"), unit: "ms" };
    const replay = {
      id: "recorded",
      says: "It works.",
      kind: "replay",
      withinSeconds: 30,
    };
    file([
      { ...budget, measure: failing },
      { ...ratchet, measure: failing },
      { ...replay, run: node("process.exit(3)") },
      { ...budget, id: "unit", measure: { ...measure, unit: "s" } },
    ]);
    write("number", "41");
    commit();
    const now = { ...replay, run: node("") };
    file([budget, ratchet, now, { ...budget, id: "unit" }]);
    const { code, findings } = report("--base", "HEAD");
    // The ratchet has nothing to be held against, and that is not a pass.
    expect(code).toBe(2);
    expect(findings.map(({ status, before }) => ({ status, before }))).toEqual([
      { status: "kept", before: null },
      { status: "error", before: null },
      { status: "kept", before: null },
      { status: "kept", before: null },
    ]);
    // The number now is on the record all the same.
    expect(findings[1]).toMatchObject({ measured: 41, pin: null });
    const line = check("--base", "HEAD", "--only", "slower").out;
    expect(line).toMatch(/^no pin: slower: There is no pin/);
    expect(findings.map(({ beforeReason }) => beforeReason)).toEqual([
      "The measure at the base exited with code 4.",
      "The measure at the base exited with code 4.",
      "At the base: The replay exited with code 3; it must exit 0 within 30 seconds.",
      "The number at the base, 41 s, is not in ms.",
    ]);
    expectGone();
  });

  it("runs the install step once in the worktree, and says when it failed", () => {
    // The number is in a file that is not in the repository: the install step makes it.
    const install = "require('fs').appendFileSync('number', '4')";
    file([budget, { ...budget, id: "again" }]);
    commit();
    write("number", "7");
    const missing = report("--base", "HEAD").findings[0];
    expect(missing).toMatchObject({ before: null, measured: 7 });

    file([budget, { ...budget, id: "again" }], {
      baseInstall: { run: node(install) },
    });
    const installed = report("--base", "HEAD").findings;
    expect(installed.map(({ before }) => before)).toEqual([4, 4]);
    expect(readFileSync(join(app, "number"), "utf8")).toBe("7");

    file([budget], { baseInstall: { run: node("process.exit(5)") } });
    const failed = report("--base", "HEAD");
    expect(failed.code).toBe(0);
    expect(failed.findings[0]?.beforeReason).toBe(
      "The install step at the base exited with code 5.",
    );
    expectGone();
  });
});

describe("--base that names no commit, or is stopped", () => {
  it.each([
    [["--base"], "--base needs a value"],
    [["--base", ""], "is not a commit"],
    [["--base", "no-such-branch"], "is not a commit"],
    [["--base", "HEAD", "HEAD~1"], "--base takes one commit"],
  ])("refuses %j before it runs anything", (args, says) => {
    file([budget]);
    const { code, out, err } = check(...args);
    expect(code).toBe(2);
    expect(out).toBe("");
    expect(err).toContain(says);
  });

  // Windows ends a process without telling it, so there is no signal to act on.
  it.skipIf(process.platform === "win32").each([
    ["is interrupted", "SIGINT", 130],
    ["was killed outright, once it is run again", "SIGKILL", null],
  ] as const)("leaves no worktree when it %s", async (_, signal, exitCode) => {
    const seen = join(dir, "measuring");
    const hangs = `require('fs').writeFileSync(${JSON.stringify(seen)}, ''); setInterval(() => {}, 1000)`;
    file([{ ...budget, measure: { run: node(hangs), unit: "ms" } }]);
    commit();
    const running = spawn(process.execPath, [CHECK, "--base", "HEAD"], {
      cwd: app,
      env: env(),
      // A group of its own, so that the test can end the measure of a checker it killed.
      detached: true,
    });
    const ended = new Promise((done) => running.on("exit", done));
    try {
      await expect.poll(() => existsSync(seen), { timeout: 20_000 }).toBe(true);
      expect(readdirSync(temp)).toHaveLength(1);
      running.kill(signal);
      expect(await ended).toBe(exitCode);
    } finally {
      if (signal === "SIGKILL" && running.pid !== undefined)
        process.kill(-running.pid, "SIGKILL");
    }
    if (signal === "SIGKILL") {
      expect(readdirSync(temp)).toHaveLength(1);
      file([budget]);
      write("number", "41");
      // The measure that hangs is the old commit's own, so the base is one after it.
      commit();
      expect(check("--base", "HEAD").code).toBe(0);
    }
    expectGone();
  });
});
