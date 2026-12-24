/**
 * `scripts/number-decisions.mjs`: placeholder decisions of a branch get the numbers after the
 * table's highest, in the table and in every reference (docs/decisions.md, its head).
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "scripts",
  "number-decisions.mjs",
);

let repo: string;

/**
 * A placeholder id, built from its parts: written out in this file it would be one more
 * reference without a row, and the script would say so about this repository.
 */
const id = (word: string, n: number): string =>
  ["D", word, String(n)].join("-");

/** A scratch repository whose table ends in `rows`, and one source file that refers to it. */
function make(rows: string[], source: string): void {
  mkdirSync(join(repo, "docs"));
  mkdirSync(join(repo, "src"));
  const head = [
    "# Decisions",
    "",
    "| # | Decision | Reason |",
    "| --- | --- | --- |",
  ];
  writeFileSync(
    join(repo, "docs", "decisions.md"),
    `${[...head, ...rows].join("\n")}\n`,
  );
  writeFileSync(join(repo, "src", "a.ts"), source);
  execFileSync("git", ["init", "-q", "."], { cwd: repo });
  execFileSync("git", ["add", "-A"], { cwd: repo });
}

function run(...args: string[]) {
  const done = spawnSync(process.execPath, [script, ...args], {
    cwd: repo,
    encoding: "utf8",
  });
  return { status: done.status, text: `${done.stdout}${done.stderr}` };
}

const read = (...parts: string[]): string =>
  readFileSync(join(repo, ...parts), "utf8");

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "ofs-number-decisions-"));
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("scripts/number-decisions.mjs", () => {
  it("numbers the placeholders after the highest row, in the table and in references", () => {
    const [w1, w2] = [id("wait", 1), id("wait", 2)];
    make(
      [
        "| 1 | a | b |",
        "| 5 | c | d |",
        `| ${w1} | e (see ${w2}) | f |`,
        `| ${w2} | g | h |`,
      ],
      `// decision ${w1} and ${w2}; not D-waiter or X${w1}\n`,
    );
    expect(run("--check").status).toBe(1);
    const done = run();
    expect(done.status).toBe(0);
    expect(done.text).toContain(`${w1} -> 6`);
    expect(read("docs", "decisions.md")).toContain("| 6 | e (see 7) | f |");
    expect(read("docs", "decisions.md")).toContain("| 7 | g | h |");
    expect(read("src", "a.ts")).toBe(
      `// decision 6 and 7; not D-waiter or X${w1}\n`,
    );
    expect(run("--check").status).toBe(0);
  });

  // A change keeps its rows in a file of its own until a release, so two changes never append
  // to the same table, which the forge cannot merge.
  describe("rows waiting in a file per change", () => {
    function waiting(name: string, text: string): void {
      mkdirSync(join(repo, "docs", "decisions"), { recursive: true });
      writeFileSync(join(repo, "docs", "decisions", name), text);
      execFileSync("git", ["add", "-A"], { cwd: repo });
    }

    it("are moved to the end of the table in the order of the files, numbered, and their files removed", () => {
      const [b1, a1, a2] = [id("beta", 1), id("alpha", 1), id("alpha", 2)];
      make(["| 1 | a | b |", "| 5 | c | d |"], `// ${b1}, ${a2}\n`);
      waiting("beta.md", `| ${b1} | from beta | r |\n`);
      waiting(
        "alpha.md",
        `| ${a1} | one | r |\n| ${a2} | two (see ${b1}) | r |\n`,
      );
      // Waiting rows are not a fault: a branch is checked before anything is numbered.
      const before = run("--check");
      expect(before.status).toBe(0);
      expect(before.text).toContain("3 waiting in 2 files");

      expect(run().status).toBe(0);
      const table = read("docs", "decisions.md");
      expect(table.trimEnd().split("\n").slice(-3)).toEqual([
        "| 6 | one | r |",
        "| 7 | two (see 8) | r |",
        "| 8 | from beta | r |",
      ]);
      expect(read("src", "a.ts")).toBe("// 8, 7\n");
      expect(existsSync(join(repo, "docs", "decisions", "alpha.md"))).toBe(
        false,
      );
      expect(existsSync(join(repo, "docs", "decisions", "beta.md"))).toBe(
        false,
      );
    });

    it("are found before the change is committed, and an ignored file is not read", () => {
      const e1 = id("early", 1);
      make(["| 1 | a | b |"], `// ${e1}\n`);
      mkdirSync(join(repo, "docs", "decisions"));
      writeFileSync(
        join(repo, "docs", "decisions", "early.md"),
        `| ${e1} | new | r |\n`,
      );
      writeFileSync(join(repo, ".gitignore"), "out.txt\n");
      writeFileSync(join(repo, "out.txt"), id("nowhere", 1));
      const done = run("--check");
      expect(done.text).toContain("1 waiting in 1 file");
      expect(done.status).toBe(0);
    });

    it("refuses a file that holds anything but rows with a placeholder id, and changes nothing", () => {
      make(["| 1 | a | b |"], "//\n");
      waiting("gamma.md", `# Notes\n| 2 | numbered by hand | r |\n`);
      for (const done of [run("--check"), run()]) {
        expect(done.status).toBe(1);
        expect(done.text).toContain("docs/decisions/gamma.md holds a line");
      }
      expect(existsSync(join(repo, "docs", "decisions", "gamma.md"))).toBe(
        true,
      );
    });

    it("refuses the same id in two files", () => {
      const d = id("delta", 1);
      make(["| 1 | a | b |"], "//\n");
      waiting("one.md", `| ${d} | x | r |\n`);
      waiting("two.md", `| ${d} | y | r |\n`);
      const done = run();
      expect(done.status).toBe(1);
      expect(done.text).toContain(`${d} is the id of two rows`);
    });
  });

  it("refuses a reference to a placeholder that has no row, and changes nothing", () => {
    const [d1, d2] = [id("doc", 1), id("doc", 2)];
    make(["| 1 | a | b |", `| ${d1} | c | d |`], `// decision ${d2}\n`);
    const done = run();
    expect(done.status).toBe(1);
    expect(done.text).toContain(`${d2} is referenced in src/a.ts`);
    expect(read("docs", "decisions.md")).toContain(`| ${d1} | c | d |`);
  });

  it("reports a table whose numbers go back", () => {
    make(["| 3 | a | b |", "| 2 | c | d |"], "\n");
    const done = run("--check");
    expect(done.status).toBe(1);
    expect(done.text).toContain("holds 2 after 3");
  });

  it("finds this repository's own table in order", () => {
    const done = spawnSync(process.execPath, [script, "--check"], {
      cwd: join(dirname(script), ".."),
      encoding: "utf8",
    });
    // A branch that still holds placeholders fails this check by design; nothing else may.
    const other = done.stderr
      .split("\n")
      .filter(
        (line) => line.trim() !== "" && !line.includes("has no number yet"),
      );
    expect(other).toEqual([]);
  });
});
