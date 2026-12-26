// @module-tag ordinary
/**
 * What a look of the loops `send-backs` and `small-findings` reads (`keptFor` in
 * `factory/poll/findings.mjs`; docs/improve.md, "What the landing sent back"): each script is run as
 * its poll runs it, with a fake `ofs` that writes down whose log it was asked for.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { Json } from "../../src/model/types.js";
import { parseJson, useTemp } from "../runtime/helpers.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const temp = useTemp();

/** So long ago that nothing found then waits for more. */
const at = (minute: number) =>
  new Date(Date.UTC(2026, 0, 5, 12, minute)).toISOString();

interface MadeTask {
  id: string;
  status: string;
  updatedAt: string;
  request: string;
  trigger?: { automation: string; key: string };
  log: Json[];
}

const FAKE_OFS = `
const { appendFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const tasks = JSON.parse(readFileSync(join(__dirname, "tasks.json"), "utf8"));
const [what, id] = process.argv.slice(2);
if (what === "tasks") console.log(JSON.stringify(tasks.map(({ log, ...task }) => task)));
else {
  appendFileSync(join(__dirname, "read.log"), id + "\\n");
  for (const event of tasks.find((task) => task.id === id).log) console.log(JSON.stringify(event));
}
`;

/** A home, and an `ofs` that has the tasks it is told of. */
function setup(automation: string, script: string) {
  const bin = temp("bin");
  const home = temp("home");
  const program = join(bin, "fake.cjs");
  const reads = join(bin, "read.log");
  writeFileSync(program, FAKE_OFS);
  const run = `"${process.execPath}" "${program}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${bin}${delimiter}${process.env["PATH"] ?? ""}`;
  return {
    kept: join(home, automation, "ofs-runtime.json"),
    /** One look at these tasks: what it listed, and whose logs it read. */
    look(tasks: MadeTask[]) {
      writeFileSync(join(bin, "tasks.json"), JSON.stringify(tasks));
      writeFileSync(reads, "");
      const ran = spawnSync(
        process.execPath,
        [join(ROOT, script), "--since", "2026-01-01"],
        {
          encoding: "utf8",
          env: { ...process.env, PATH: path, Path: path, OFS_HOME: home },
        },
      );
      expect(ran.status, ran.stderr).toBe(0);
      const read = readFileSync(reads, "utf8").split("\n").filter(Boolean);
      return { out: ran.stdout, read };
    },
  };
}

const accepted = (
  minute: number,
  stage: string,
  outputs: { [name: string]: Json },
) => ({
  id: `e-${stage}-${minute}`,
  type: "output.accepted",
  stage,
  time: at(minute),
  payload: { outputs },
});

/** A completed task that a landing sent back once, and whose review left a note. */
const change = (id: string, minute: number): MadeTask => ({
  id,
  status: "completed",
  updatedAt: at(minute + 3),
  request: "Change it.",
  log: [
    accepted(minute, "land", { result: "broken", reason: "it broke" }),
    accepted(minute + 1, "review", {
      verdict: "approved",
      findings: [
        {
          severity: "low",
          file: "src/a.ts",
          line: 3,
          description: `A note of ${id}.`,
          blocks: "none",
        },
      ],
    }),
    { type: "task.completed", time: at(minute + 3), payload: {} },
  ],
});
const quiet = (id: string, minute: number): MadeTask => ({
  id,
  status: "completed",
  updatedAt: at(minute),
  request: "Change it.",
  log: [{ type: "task.completed", time: at(minute), payload: {} }],
});

/** The task that was started with what a look listed. */
function started(automation: string, out: string): MadeTask {
  const item = parseJson(
    z.looseObject({ key: z.string(), request: z.string() }),
    out,
  );
  return {
    ...quiet("t-batch", 30),
    request: `The automation's text.\n\n${item.request}`,
    trigger: { automation, key: item.key },
  };
}

describe.each([
  ["send-backs", "factory/poll/send-backs.mjs"],
  ["small-findings", "factory/poll/findings.mjs"],
])("a look of %s", (automation, script) => {
  it("AC1: reads no log again while nothing is new, then only the one that changed", () => {
    const { look } = setup(automation, script);
    const tasks = [quiet("t-one", 1), quiet("t-two", 2)];
    expect(look(tasks)).toEqual({ out: "", read: ["t-one", "t-two"] });
    expect(look(tasks)).toEqual({ out: "", read: [] });
    const changed = look([quiet("t-one", 1), change("t-two", 10)]);
    expect(changed.read).toEqual(["t-two"]);
    expect(changed.out).toContain("t-two");
    expect(look([...tasks, quiet("t-new", 20)]).read).toEqual([
      // Its time is not the one that was kept, so it is read, whichever is the later.
      "t-two",
      "t-new",
    ]);
  });

  it("AC1, AC3: lists what was found until a task was started with it, and then no more", () => {
    const { look } = setup(automation, script);
    const tasks = [change("t-one", 1), quiet("t-two", 2)];
    const first = look(tasks);
    expect(first.out).toContain("t-one");
    // The runner stopped before it started the task.
    expect(look(tasks)).toEqual({ out: first.out, read: [] });
    const handed = [...tasks, started(automation, first.out)];
    look(handed);
    expect(look(handed)).toEqual({ out: "", read: [] });
  });

  it("AC3: finds the same without what was kept, and hands none on twice", () => {
    const { look, kept } = setup(automation, script);
    const tasks = [change("t-one", 1), change("t-two", 10)];
    const first = look(tasks);
    expect(existsSync(kept)).toBe(true);
    rmSync(kept);
    expect(look(tasks)).toEqual(first);
    // As after a machine that lost power while it wrote.
    writeFileSync(kept, '{"code":');
    expect(look(tasks)).toEqual(first);
    const handed = [...tasks, started(automation, first.out)];
    rmSync(kept);
    expect(look(handed).out).toBe("");
  });

  it("reads all again when what was kept is of another version of the script", () => {
    const { look, kept } = setup(automation, script);
    const tasks = [change("t-one", 1)];
    const first = look(tasks);
    const file = parseJson(z.looseObject({}), readFileSync(kept, "utf8"));
    writeFileSync(kept, JSON.stringify({ ...file, code: "older" }));
    expect(look(tasks)).toEqual(first);
  });
});
