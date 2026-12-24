/**
 * `guarantees/check.mjs` as a person or a factory runs it: a file, a command line, what it prints
 * and how it exits (docs/guarantees.md).
 */
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { readGuarantees } from "../../guarantees/format.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CHECK = join(ROOT, "guarantees", "check.mjs");
const EXAMPLE = join(ROOT, "examples", "guarantees", "guarantees.yaml");

/** The fields the document lists, and no others: `limit`, or for a ratchet `pin`. */
const base = {
  id: z.string(),
  kind: z.enum(["budget", "ratchet", "replay", "stress"]),
  status: z.enum(["kept", "broken", "error"]),
  says: z.string(),
  measured: z.number().nullable(),
  unit: z.string(),
  message: z.string(),
  command: z.string(),
  seconds: z.number(),
};
const Report = z.strictObject({
  version: z.literal(1),
  findings: z.array(
    z.union([
      z.strictObject({ ...base, limit: z.number() }),
      z.strictObject({ ...base, pin: z.number().nullable() }),
    ]),
  ),
  errors: z.array(z.string()),
});

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "guarantees-"));
  file = join(dir, "guarantees.yaml");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** What a test writes for a command: any part may be missing or wrong. */
interface Command {
  run?: string | string[];
  shell?: boolean;
}
interface Measure extends Command {
  unit?: string;
  path?: string;
  runs?: number;
  timeoutSeconds?: number;
  /** A key the format does not have. */
  runz?: number;
}
interface Entry extends Command {
  id?: string;
  says?: string;
  kind?: string;
  measure?: Measure;
  max?: number;
  min?: number;
  direction?: string;
  pin?: number | string | { file: string };
  tolerance?: number | string;
  withinSeconds?: number;
  /** A key the format does not have. */
  maxx?: number;
}

const node = (script: string): string[] => [process.execPath, "-e", script];
/** A measure that prints `text`. */
const prints = (text: string | number, more: Measure = {}): Measure => ({
  run: node(`console.log(${JSON.stringify(String(text))})`),
  unit: "ms",
  ...more,
});
const budget = (measure: Measure, more: Entry = { max: 100 }): Entry => ({
  id: "speed",
  says: "It is fast.",
  kind: "budget",
  measure,
  ...more,
});
const ratchet = (measured: number, more: Entry = {}): Entry => ({
  id: "speed",
  says: "It gets no slower.",
  kind: "ratchet",
  direction: "lower",
  pin: 50,
  tolerance: "5%",
  measure: prints(measured),
  ...more,
});
const replay = (script: string, more: Entry = {}): Entry => ({
  id: "recorded",
  says: "What was recorded still works.",
  kind: "replay",
  run: node(script),
  withinSeconds: 30,
  ...more,
});

const write = (...guarantees: Entry[]): void =>
  writeFileSync(file, stringify({ version: 1, guarantees }));

function check(...args: string[]) {
  const run = spawnSync(process.execPath, [CHECK, ...args], {
    cwd: dir,
    encoding: "utf8",
  });
  return { code: run.status, out: run.stdout, err: run.stderr };
}

/** Waits until no process has this id. */
async function expectEnded(pid: number): Promise<void> {
  const runs = (): boolean => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  await expect.poll(runs, { timeout: 10_000 }).toBe(false);
}

/** The checker's `--json` answer on the given guarantees. */
function report(guarantees: Entry[], ...args: string[]) {
  write(...guarantees);
  const { code, out } = check("--json", ...args);
  return { code, ...Report.parse(JSON.parse(out)) };
}

describe("a budget", () => {
  it("is broken past its limit and kept within it, with the number, the limit and the unit", () => {
    write(budget(prints(120)));
    const broken = check();
    expect(broken.code).toBe(1);
    expect(broken.out).toBe(
      "broken: speed: 120 ms is over the limit of 100 ms; bring it back to 100 ms or less. (It is fast.)\n",
    );
    write(budget(prints(80)));
    const kept = check();
    expect(kept.code).toBe(0);
    expect(kept.out).toBe(
      "kept: speed: 80 ms is within the limit of at most 100 ms. (It is fast.)\n",
    );
  });

  it("takes a lower limit, a JSON path and the median of several runs", () => {
    // Each run counts itself in a file and gives 1, 90, 5: the median is 5, the mean is not.
    const counting =
      "const fs = require('fs'); fs.appendFileSync('runs', 'x'); " +
      "const n = fs.readFileSync('runs', 'utf8').length; " +
      "console.log('noise'); console.log(JSON.stringify({ at: [{ p95: [1, 90, 5][n - 1] }] }))";
    const measure = {
      run: node(counting),
      path: "at.0.p95",
      runs: 3,
      unit: "%",
    };
    const { code, findings } = report([budget(measure, { min: 10 })]);
    expect(code).toBe(1);
    expect(findings[0]).toMatchObject({
      status: "broken",
      measured: 5,
      limit: 10,
      unit: "%",
    });
  });
});

describe("a ratchet", () => {
  it("keeps a number inside the tolerance, breaks past it, and says when the pin can move", () => {
    const { code, findings } = report([
      ratchet(52, { id: "a" }),
      ratchet(53, { id: "b" }),
      ratchet(40, { id: "c" }),
      ratchet(48, { id: "d", direction: "higher", tolerance: 2 }),
      ratchet(47, { id: "e", direction: "higher", tolerance: 2 }),
      // 0.7 + 0.1 is under 0.8 in binary fractions, and exactly at the tolerance for a person.
      ratchet(0.8, { id: "f", pin: 0.7, tolerance: 0.1 }),
    ]);
    expect(code).toBe(1);
    expect(findings.map(({ id, status }) => `${id} ${status}`)).toEqual([
      "a kept",
      "b broken",
      "c kept",
      "d kept",
      "e broken",
      "f kept",
    ]);
    expect(findings[2]?.message).toContain("the pin can move");
    expect(findings[0]?.message).not.toContain("can move");
    expect(findings[1]).toMatchObject({ measured: 53, pin: 50, unit: "ms" });
    expect(readFileSync(file, "utf8")).toContain("pin: 50");
  });

  it("moves the pin with --update-pins when the number is better, and only the pin", () => {
    write(ratchet(40), ratchet(60, { id: "other" }));
    const before = readFileSync(file, "utf8").replace(
      "pin: 50",
      "pin:   50 # as of spring",
    );
    writeFileSync(file, before);
    const run = check("--update-pins");
    expect(run.code).toBe(1);
    expect(run.out).toContain("the pin was moved to it");
    // The other ratchet measured worse: its pin of 50 stands.
    expect(readFileSync(file, "utf8")).toBe(
      before.replace("pin:   50 #", "pin:   40 #"),
    );
    expect(readdirSync(dir)).toEqual(["guarantees.yaml"]);
    // Again: the pin is where the number is, and nothing changes.
    const again = check("--update-pins", "--only", "speed");
    expect(again.code).toBe(0);
    expect(again.out).toContain("no worse than the pin of 40 ms");
  });

  it("keeps its pin in the pins file it names", () => {
    const pins = join(dir, "pins.json");
    writeFileSync(pins, JSON.stringify({ speed: 50, other: 7 }));
    const pin = { file: "pins.json" };
    const better = report([ratchet(40, { pin })], "--update-pins");
    expect(better).toMatchObject({ code: 0, findings: [{ pin: 50 }] });
    expect(JSON.parse(readFileSync(pins, "utf8"))).toEqual({
      speed: 40,
      other: 7,
    });
    const worse = report([ratchet(60, { pin })], "--update-pins");
    expect(worse).toMatchObject({ code: 1, findings: [{ pin: 40 }] });
    expect(JSON.parse(readFileSync(pins, "utf8")).speed).toBe(40);
    const missing = report([ratchet(1, { id: "unknown", pin })]);
    expect(missing).toMatchObject({
      code: 2,
      findings: [{ status: "error", pin: null }],
    });
  });

  it("does not move a pin that is shared with another place in the file", () => {
    write(ratchet(40), budget(prints(1), { id: "b", max: 50 }));
    const shared = readFileSync(file, "utf8")
      .replace("pin: 50", "pin: &shared 50")
      .replace("max: 50", "max: *shared");
    writeFileSync(file, shared);
    const run = check("--update-pins");
    expect(run.code).toBe(2);
    expect(run.out).toMatch(
      /^pin not moved: speed: 40 ms .* the pin could not be moved: the pin is not written as/,
    );
    expect(run.out).not.toContain("could not be measured");
    expect(readFileSync(file, "utf8")).toBe(shared);
  });

  it("says so when the file lost its list while the measure ran", () => {
    const script = `require('fs').writeFileSync('guarantees.yaml', 'guarantees:'); console.log(40)`;
    const measure = { run: node(script), unit: "ms" };
    const { code, findings } = report(
      [ratchet(0, { measure })],
      "--update-pins",
    );
    expect(code).toBe(2);
    expect(findings[0]?.message).toContain("changed while the measure ran");
  });
});

describe("a replay and a stress scenario", () => {
  it("are broken by a non-zero exit and by the time limit, and the message says which", () => {
    const { code, findings } = report([
      replay("console.error('order 7 differs'); process.exit(3)", { id: "a" }),
      replay("setInterval(() => {}, 1000)", { id: "b", withinSeconds: 0.3 }),
      replay("", { id: "c", kind: "stress" }),
    ]);
    expect(code).toBe(1);
    expect(findings.map(({ status }) => status)).toEqual([
      "broken",
      "broken",
      "kept",
    ]);
    expect(findings[0]?.message).toContain("exited with code 3");
    expect(findings[0]?.message).toContain("order 7 differs");
    expect(findings[1]?.message).toContain("ran past its limit of 0.3 seconds");
  });

  it("a command that is stopped is ended with what it started", async () => {
    // A measure that never ends, two processes under its shell. The scenario ends once the last
    // of them runs, which stops the measure as a time limit does, without waiting for one.
    writeFileSync(
      join(dir, "parent.cjs"),
      `const { spawn } = require("node:child_process");
       spawn(process.execPath, ["child.cjs"], { stdio: "inherit" });
       setInterval(() => {}, 1000);`,
    );
    writeFileSync(
      join(dir, "child.cjs"),
      `const fs = require("node:fs");
       fs.writeFileSync("pid.tmp", String(process.pid));
       fs.renameSync("pid.tmp", "pid");
       setInterval(() => {}, 1000);`,
    );
    const scenario =
      "const fs = require('fs'); const t = setInterval(() => " +
      "{ if (fs.existsSync('pid')) clearInterval(t); }, 20)";
    const measure = { run: "node parent.cjs", shell: true, unit: "MB" };
    const { code } = report([
      replay(scenario, { kind: "stress", measure, max: 1 }),
    ]);
    expect(code).toBe(2);
    await expectEnded(Number(readFileSync(join(dir, "pid"), "utf8")));
  });

  it("a stress scenario's number is taken while it runs", () => {
    // The scenario ends only once the measure's process is gone, which it is when the checker has
    // taken its end; and a little later, for a system that says so sooner.
    const scenario =
      "const fs = require('fs'); fs.writeFileSync('up', ''); " +
      "const t = setInterval(() => { if (!fs.existsSync('pid')) return; " +
      "try { process.kill(Number(fs.readFileSync('pid', 'utf8')), 0); } " +
      "catch { clearInterval(t); setTimeout(() => {}, 300); } }, 20)";
    const measure = {
      run: node(
        "const fs = require('fs'); const t = setInterval(() => { if (fs.existsSync('up')) " +
          "{ clearInterval(t); fs.writeFileSync('pid.tmp', String(process.pid)); " +
          "fs.renameSync('pid.tmp', 'pid'); console.log(120); } }, 20)",
      ),
      unit: "MB",
    };
    const stress = { kind: "stress", measure, max: 100 };
    const { code, findings } = report([replay(scenario, stress)]);
    expect(code).toBe(1);
    expect(findings[0]).toMatchObject({ measured: 120, limit: 100 });

    const slow = { run: node("setInterval(() => {}, 1000)"), unit: "MB" };
    const late = report([replay("", { ...stress, measure: slow })]);
    expect(late.code).toBe(2);
    expect(late.findings[0]?.message).toContain("when the scenario ended");
  });
});

describe("a measure that gives no number", () => {
  it.each([
    ["fails", { run: node("console.log(1); process.exit(4)") }, "code 4"],
    ["prints nothing", { run: node("") }, "printed nothing"],
    ["prints words", prints("80 ms"), "not a number"],
    ["prints no JSON", prints("80 ms", { path: "a" }), "not JSON"],
    ["has nothing at its path", prints('{"a":"1"}', { path: "a" }), 'at "a"'],
    ["cannot be started", { run: ["no-such-program-here"] }, "not be started"],
    [
      "runs too long",
      { run: node("setInterval(() => {}, 1000)"), timeoutSeconds: 0.2 },
      "limit of 0.2 seconds",
    ],
  ])("because it %s is an error, never kept", (_, measure, message) => {
    const { code, findings } = report([budget({ unit: "ms", ...measure })]);
    expect(code).toBe(2);
    expect(findings[0]).toMatchObject({ status: "error", measured: null });
    expect(findings[0]?.message).toContain(message);
  });

  it("decides the exit code when another guarantee is broken", () => {
    write(budget(prints(120)), budget(prints("x"), { id: "b", max: 1 }));
    const { code, out } = check();
    expect(code).toBe(2);
    expect(out).toMatch(/^broken: speed: .*\ncould not be measured: b: .*\n$/);
  });
});

describe("a file that is not valid", () => {
  const validator = new Ajv2020({ strict: false }).compile(
    JSON.parse(readFileSync(join(ROOT, "guarantees/schema.json"), "utf8")),
  );
  const { id: _, ...noId } = budget(prints(1));

  it.each<[string, Entry, string]>([
    ["an unknown key", budget(prints(1), { max: 1, maxx: 2 }), '"maxx"'],
    [
      "an unknown key of a measure",
      budget(prints(1, { runz: 2 })),
      'guarantees[1].measure ("speed") has the unknown key "runz"',
    ],
    ["no id", noId, 'guarantees[1] has no "id"'],
    ["another kind's key", budget(prints(1), { max: 1, pin: 2 }), '"pin"'],
    ["no limit", budget(prints(1), {}), 'exactly one of "max", "min"'],
    ["both limits", budget(prints(1), { max: 1, min: 0 }), "exactly one of"],
    ["an unknown kind", budget(prints(1), { kind: "wish" }), "kind"],
    ["a line without a shell", replay("", { run: "node x" }), "a list"],
    ["a list for a shell", replay("", { shell: true }), "a string"],
    ["a stress limit of nothing", replay("", { kind: "stress", max: 1 }), "no"],
    ["a tolerance in words", ratchet(1, { tolerance: "some" }), "tolerance"],
    ["a pin in words", ratchet(1, { pin: "main" }), "pin"],
    ["no time at all", replay("", { withinSeconds: 0 }), "more than 0"],
  ])("with %s is refused, and the problem says where", (_name, entry, says) => {
    const first = replay("");
    write(first, entry);
    expect(() => readGuarantees(file)).toThrow(says);
    // Another validator agrees with the checker's own reading of the schema.
    expect(validator({ version: 1, guarantees: [first, entry] })).toBe(false);
    expect(validator({ version: 1, guarantees: [first] })).toBe(true);
  });

  it("with a repeated id, broken YAML or no file at all exits 2 with the reason in --json", () => {
    // Each would leave a file behind if it ran.
    const leaves = replay("require('fs').writeFileSync('ran', '')");
    const twice = report([leaves, leaves]);
    expect(twice).toMatchObject({ code: 2, findings: [] });
    expect(twice.errors.join()).toContain('the id "recorded"');
    expect(existsSync(join(dir, "ran"))).toBe(false);
    writeFileSync(file, "version: 1\nguarantees: [\n");
    expect(check("--json").code).toBe(2);
    rmSync(file);
    const none = check("--json");
    expect(none.code).toBe(2);
    expect(Report.parse(JSON.parse(none.out)).errors.join()).toContain(
      "guarantees.yaml",
    );
  });
});

describe("the command line", () => {
  it("runs the example, one finding for each guarantee", () => {
    const { code, out } = check("--json", "--file", EXAMPLE);
    const { findings } = Report.parse(JSON.parse(out));
    expect(findings.map(({ kind, status }) => [kind, status])).toEqual([
      ["budget", "kept"],
      ["ratchet", "kept"],
      ["replay", "kept"],
      ["stress", "kept"],
    ]);
    expect(code).toBe(0);
  });

  it("limits what runs with --only and --kind", () => {
    const all = [
      budget(prints(1), { id: "a", max: 2 }),
      budget(prints(1), { id: "b", max: 2 }),
      replay("", { id: "c" }),
    ];
    const ids = (...args: string[]) =>
      report(all, ...args).findings.map(({ id }) => id);
    expect(ids("--only", "a", "c")).toEqual(["a", "c"]);
    expect(ids("--kind", "replay")).toEqual(["c"]);
    expect(ids("--only", "a", "c", "--kind", "budget", "stress")).toEqual([
      "a",
    ]);
  });

  it.each([
    [["--only", "nobody"], '"nobody"'],
    [["--kind", "wish"], '"wish"'],
    [["--only", "speed", "--kind", "stress"], "no guarantee fits"],
    [["--only"], "--only needs a value"],
    [["--jsn"], "--jsn"],
  ])("refuses %j instead of checking nothing", (args, says) => {
    write(budget(prints(1)));
    const { code, err } = check(...args);
    expect(code).toBe(2);
    expect(err).toContain(says);
  });

  // Windows ends a process without telling it, so there is no signal to pass on.
  it.skipIf(process.platform === "win32")(
    "ends the command it is running when it is told to stop",
    async () => {
      write(
        replay(
          "console.log(1); require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)",
        ),
      );
      const running = spawn(process.execPath, [CHECK], { cwd: dir });
      const ended = new Promise((done) => running.on("exit", done));
      const pidFile = join(dir, "pid");
      await expect
        .poll(() => existsSync(pidFile) && readFileSync(pidFile, "utf8"), {
          timeout: 20_000,
        })
        .toMatch(/^\d+$/);
      running.kill("SIGTERM");
      expect(await ended).toBe(143);
      const pid = Number(readFileSync(pidFile, "utf8"));
      await expectEnded(pid);
    },
  );
});
