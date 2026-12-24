/**
 * The tests of the numbers do not depend on the present day (docs/quality.md, "The clock and the
 * time zone"): none reads the machine's clock, and they pass just before and just after midnight.
 */
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const VITEST = join(ROOT, "node_modules/vitest/vitest.mjs");

/** A comment or a string (left out), or a template literal (kept: it may hold code). */
const NOT_CODE =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`/g;

/** What the scan looks at, in the order of the source. */
const TOKEN = new RegExp(
  [
    // A block that runs before each test: the clock it sets holds for the tests beside it.
    String.raw`(?<hook>\bbefore(?:Each|All)\(\s*(?:async\s*)?\(\)\s*=>\s*\{)`,
    String.raw`(?<open>\{)`,
    String.raw`(?<close>\})`,
    String.raw`(?<end>;)`,
    String.raw`(?<fix>\bvi\s*\.\s*(?:setSystemTime\(\s*(?!\))|useFakeTimers\((?=\s*\{[^}]*\bnow\b)))`,
    // Not as the body of an arrow (`afterEach(() => vi.useRealTimers())`), which runs later.
    String.raw`(?<real>(?<!=>\s*)\bvi\s*\.\s*useRealTimers\b)`,
    String.raw`(?<read>\bDate\s*\.\s*now\b|\bnew\s+Date\b(?!\s*\(\s*[^)\s])|(?<!\bnew\s+|[.\w])Date\(\s*\))`,
  ].join("|"),
  "g",
);

/**
 * The lines of `source` that read the present where no fake clock was given a time: neither
 * earlier in a block around the read nor in a `beforeEach` or `beforeAll` of one. The time given
 * must not be the machine's own, so a read inside that call counts too. A reader of the source
 * does not see a clock under another name (`const D = Date`) or one that a helper reads.
 */
function presentReads(source: string): number[] {
  const code = source.replace(NOT_CODE, (text) => {
    if (text.startsWith("`")) return text;
    // A string is still an argument, so it leaves a mark; a comment leaves none.
    return text.replace(/[^\n]/g, text.startsWith("/") ? " " : "_");
  });
  const scopes = [{ fixed: false, hook: false }];
  const lines: number[] = [];
  let setting = false;
  for (const match of code.matchAll(TOKEN)) {
    const found = match.groups ?? {};
    const scope = scopes.at(-1);
    if (scope === undefined)
      throw new Error("a block closes that never opened");
    if (found["hook"] ?? found["open"])
      scopes.push({ fixed: scope.fixed, hook: found["hook"] !== undefined });
    else if (found["close"]) {
      scopes.pop();
      const outer = scopes.at(-1);
      if (scope.hook && outer !== undefined) outer.fixed = scope.fixed;
    } else if (found["fix"]) setting = true;
    else if (found["end"]) {
      // The call has ended, so the clock is set from here on.
      if (setting) scope.fixed = true;
      setting = false;
    } else if (found["real"]) scope.fixed = false;
    else if (!scope.fixed)
      lines.push(code.slice(0, match.index).split("\n").length);
  }
  return lines;
}

const READS = [
  "const now = new Date();",
  "const now = new Date;",
  "const now = new Date( );",
  "const now = Date.now();",
  "const home = open({ now: Date.now });",
  "const text = Date();",
  "const text = `${Date.now()}`;",
  "vi.useFakeTimers(); const now = Date.now();",
  "vi.setSystemTime(Date.now());",
  "vi.useFakeTimers({ now: new Date() });",
  "vi.setSystemTime(NOW); vi.useRealTimers(); const now = Date.now();",
  'it("a", () => { vi.setSystemTime(NOW); }); it("b", () => { Date.now(); });',
];

const ALLOWED = [
  'const at = new Date("2026-03-08T15:00:00Z");',
  "const at = new Date(\n  FIXTURE_NOW,\n);",
  'const at = Date.parse("2026-03-08T15:00:00Z") + Date.UTC(2026, 2, 8);',
  "// Date.now() is the machine's\n/* new Date() too */",
  'it("never calls Date.now()", () => {});',
  "vi.setSystemTime(NOW); const now = Date.now();",
  "vi.useFakeTimers({ now: NOW }); const now = new Date();",
  'beforeEach(() => { vi.setSystemTime(NOW); }); it("a", () => { Date.now(); });',
  'beforeEach(() => vi.setSystemTime(NOW)); it("a", () => { new Date(); });',
  "beforeEach(() => { vi.setSystemTime(NOW); }); afterEach(() => vi.useRealTimers()); new Date();",
];

/** The tests that count in days, run in a Vitest of their own that believes it is `now`. */
function suiteAt(now: string): Promise<{ status: number | null; out: string }> {
  const child = spawn(
    process.execPath,
    [
      VITEST,
      "run",
      "--project=suite",
      "test/numbers/report.test.ts",
      "test/ui/numbers.test.ts",
      "test/ui/clock.test.ts",
    ],
    { cwd: ROOT, env: { ...process.env, OFS_TEST_NOW: now } },
  );
  let out = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => {
      out += text;
    });
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, out }));
  });
}

describe("the tests of the numbers and the machine's clock", () => {
  it("finds a read of the present outside a fake clock, however it is written", () => {
    for (const source of READS)
      expect(presentReads(source), source).toEqual([1]);
    expect(presentReads("const a = 1;\nconst b = Date.now();")).toEqual([2]);
  });

  it("allows a given time, a mention, and a read under a fake clock", () => {
    for (const source of ALLOWED)
      expect(presentReads(source), source).toEqual([]);
  });

  it("no file under test/numbers reads the present", () => {
    const folder = join(ROOT, "test/numbers");
    const files = readdirSync(folder, {
      recursive: true,
      encoding: "utf8",
    }).filter((name) => name.endsWith(".ts"));
    expect(files).toContain("report.test.ts");
    const reads = files.flatMap((name) =>
      presentReads(readFileSync(join(folder, name), "utf8")).map(
        (line) => `test/numbers/${name}:${line}`,
      ),
    );
    expect(
      reads,
      "give the code a fixed `now`, or set the time of the fake clock first",
    ).toEqual([]);
  });

  // The first ends its day while it runs or soon after; a build of the fixture is part of each.
  it.concurrent.each(["23:58", "00:01"])(
    "the date ranges hold at %s",
    async (time) => {
      const run = await suiteAt(`2026-12-23T${time}:00`);
      expect(run.status, run.out).toBe(0);
      expect(run.out).toMatch(/3 passed/);
    },
  );
});
