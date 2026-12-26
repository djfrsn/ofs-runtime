/**
 * The check behind each turn of the implementer (`quality/checkpoint.ts`): which tests a change gets
 * before its review, and that the rest is left to the landing and to main. The command runs in a
 * small repository whose scripts say what they were given.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  browserTestsOf,
  changedFiles,
  testsReaching,
} from "../../quality/moved-tests.ts";
import { git } from "../helpers/delivery.js";
import { copyRepo } from "../helpers/repo-template.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const NEXT = "test/browser/next";
const OPENS = `${NEXT}/opens.test.ts`;
const WALK = `${NEXT}/sections.test.ts`;
const PHONE = `${NEXT}/phone-width.test.ts`;
const WORDS = `${NEXT}/risk-words.test.ts`;

const says = (name: string) =>
  `node -e "console.log('ran', '${name}', ...process.argv.slice(1))" --`;
const manifest = (name: string) =>
  JSON.stringify({
    scripts: {
      "check:delivery": says("quick"),
      test: says(name),
      "test:browser": `node -e "console.log('ran', 'browser', process.env.OFS_BROWSER_PAGES, ...process.argv.slice(1))" --`,
    },
  });

/** With `red` its browser suite fails, whatever it is given. */
function workspace({ red = false } = {}) {
  const repo = copyRepo(temp("checkpoint"), {
    "package.json": red
      ? manifest("root").replace(
          "'browser',",
          "'browser', process.exitCode = 1,",
        )
      : manifest("root"),
    "app/package.json": manifest("app"),
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": 'export { a } from "./a.js";\n',
    "docs/start.md": "old\n",
    "app/src/pages/inbox/inbox.tsx": "export const Inbox = 1;\n",
    "app/src/pages/inbox/inbox.test.tsx": 'import "./inbox";\n',
    "test/a.test.ts": 'import "../src/a.js";\n',
    "test/b.test.ts": 'import "../src/b.js";\n',
    "test/other.test.ts": "",
    [OPENS]: "",
    [`${NEXT}/inbox.test.ts`]: "",
    [`${NEXT}/inbox-act.test.ts`]: "",
    "app/src/kit/tabs.bench.tsx": "export const SECTIONS = [];\n",
    "app/src/kit/words.css": ".a { color: red }\n.checks { top: 0 }\n",
    "app/src/kit/words.ts": 'export const LOW = "The checks alone decide.";\n',
    "app/src/pages/inbox/inbox.bench.ts": "export const BENCH = 1;\n",
    [WALK]: "// @walks sections states\n",
    [PHONE]: "// @walks states\n",
    [WORDS]: '// @walks words\nimport "x";\n"The checks alone decide.";\n',
  });
  const base = git(repo, "rev-parse", "HEAD");
  const start = () =>
    spawnSync(process.execPath, [join(ROOT, "quality/checkpoint.ts")], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, OFS_TASK_BASE: base },
    });
  const run = () => {
    const ran = start();
    expect(ran.status, ran.stderr).toBe(0);
    return ran.stdout.split(/\r?\n/).filter((line) => line.startsWith("ran "));
  };
  return { repo, base, run, start };
}

describe("the implementation checkpoint", () => {
  it("AC1: runs the quick check and the tests that reach the change, and neither suite as a whole", () => {
    const { repo, run } = workspace();
    writeFileSync(join(repo, "src/a.ts"), "export const a = 2;\n");
    expect(run()).toEqual([
      "ran quick",
      "ran root --maxWorkers=4 test/a.test.ts test/b.test.ts",
    ]);
  });

  it("AC7: runs the short browser test of a page the change touches and the browser tests it edits, and no other", () => {
    const { repo, run } = workspace();
    const page = "app/src/pages/inbox/inbox.tsx";
    writeFileSync(join(repo, page), "export const Inbox = 2;\n");
    writeFileSync(join(repo, NEXT, "inbox-act.test.ts"), "// edited\n");
    expect(run()).toEqual([
      "ran quick",
      "ran app --maxWorkers=4 src/pages/inbox/inbox.test.tsx",
      `ran browser inbox ${NEXT}/inbox-act.test.ts ${OPENS}`,
    ]);
  });

  it("runs the tests that walk every section for a section that is added, and fails when one of them does", () => {
    const { repo, run } = workspace();
    const section = "app/src/kit/drafts.bench.tsx";
    writeFileSync(join(repo, section), "export const SECTIONS = [];\n");
    expect(run().at(-1)).toMatch(new RegExp(`^ran browser +${WALK}$`));

    const failing = workspace({ red: true });
    writeFileSync(join(failing.repo, section), "export const SECTIONS = [];\n");
    const ran = failing.start();
    expect(ran.stdout).toContain(WALK);
    expect(ran.status).not.toBe(0);
    expect(ran.stdout).not.toContain("the checkpoint passed");
  });

  it("runs the tests that walk every state for a state that is added to a page", () => {
    const { repo, run } = workspace();
    const states = "app/src/pages/inbox/inbox.bench.ts";
    writeFileSync(join(repo, states), "export const BENCH = 2;\n");
    expect(run().at(-1)).toMatch(new RegExp(`^ran browser +${PHONE} ${WALK}$`));
  });

  it("runs the walking test that holds a sentence the change edits, also one of an earlier commit", () => {
    const { repo, run } = workspace();
    const words = join(repo, "app/src/kit/words.ts");
    writeFileSync(words, 'export const LOW = "Nobody looks at it.";\n');
    git(repo, "commit", "-q", "-a", "-m", "say it anew");
    expect(run().at(-1)).toBe(`ran browser undefined ${OPENS} ${WORDS}`);
  });

  it("runs none for a colour in a stylesheet that names a word of such a test", () => {
    const { repo, run } = workspace();
    const sheet = join(repo, "app/src/kit/words.css");
    writeFileSync(sheet, ".a { color: blue }\n.checks { top: 0 }\n");
    expect(run().at(-1)).toBe(`ran browser undefined ${OPENS}`);
  });

  it("runs no walking test for a change without page code", () => {
    const { repo, run } = workspace();
    writeFileSync(join(repo, "src/a.ts"), "export const a = 2;\n");
    writeFileSync(join(repo, "docs/start.md"), "The checks decide.\n");
    expect(run().filter((line) => line.startsWith("ran browser"))).toEqual([]);
  });

  it("AC1: leaves out what main brought while the merge of it is not committed", () => {
    const { repo, base, run } = workspace();
    git(repo, "checkout", "-q", "-b", "newer");
    writeFileSync(join(repo, "src/a.ts"), "export const a = 2;\n");
    // It names no group, which is not this change's to mend.
    writeFileSync(join(repo, "test/new.test.ts"), 'import "../src/a.js";\n');
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "main goes on");
    git(repo, "checkout", "-q", "-b", "task", base);
    writeFileSync(join(repo, "src/b.ts"), "export const b = 1;\n");
    git(repo, "commit", "-q", "-a", "-m", "the change");
    git(repo, "merge", "-q", "--no-commit", "--no-ff", "newer");
    expect(run()).toEqual([
      "ran quick",
      "ran root --maxWorkers=4 test/b.test.ts",
    ]);
  });

  it("sees earlier commits, untracked files, unstaged edits and both sides of a staged rename", () => {
    const { repo, base } = workspace();
    git(repo, "mv", "src/b.ts", "src/moved.ts");
    git(repo, "commit", "-q", "-m", "move");
    writeFileSync(join(repo, "docs/start.md"), "new\n");
    writeFileSync(join(repo, "new.txt"), "new\n");
    git(repo, "mv", "src/a.ts", "src/c.ts");
    expect(changedFiles(repo, base).toSorted()).toEqual([
      "docs/start.md",
      "new.txt",
      "src/a.ts",
      "src/b.ts",
      "src/c.ts",
      "src/moved.ts",
    ]);
    expect(() => changedFiles(repo, "--help")).toThrow("not a commit");
  });
});

const reached = (texts: ReadonlyMap<string, string>) =>
  testsReaching(texts, ["src/a.ts"])["."].length;

describe("the tests that reach a change", () => {
  it("are the nearest ones, and stop before they are too many", () => {
    const far = Array.from({ length: 60 }, (_, n): [string, string] => [
      `test/far-${n}.test.ts`,
      'import "../src/b.js";',
    ]);
    const texts = new Map([
      ["src/a.ts", ""],
      ["src/b.ts", 'import "./a.js";'],
      ["test/a.test.ts", 'import "../src/a.js";'],
      ...far,
    ]);
    expect(reached(new Map([...texts].slice(0, -1)))).toBe(60);
    expect(reached(texts)).toBe(1);
  });
});

describe("the browser tests before a review", () => {
  const files = [OPENS, `${NEXT}/task.test.ts`, `${NEXT}/shell.test.ts`];
  const of = (...changed: string[]) => browserTestsOf(files, changed);

  it("AC7: every page of the control room has a row in the short one", () => {
    const text = readFileSync(join(ROOT, OPENS), "utf8");
    const pages = readdirSync(join(ROOT, "app/src/pages"), {
      withFileTypes: true,
    }).filter((entry) => entry.isDirectory());
    expect(pages.length).toBeGreaterThan(5);
    for (const { name } of pages)
      expect(text, name).toMatch(new RegExp(`^  "?${name}"?: \\{`, "m"));
  });

  it("are the short one of each changed page, and those the change edits", () => {
    expect(of("app/src/pages/task/task.tsx", `${NEXT}/shell.test.ts`)).toEqual({
      files: [OPENS, `${NEXT}/shell.test.ts`],
      pages: ["task"],
    });
    expect(of(`${NEXT}/task.test.ts`)).toEqual({
      files: [`${NEXT}/task.test.ts`],
      pages: [],
    });
  });

  it("are the short one of every page when the change is in what they share, or in that test", () => {
    const every = { files: [OPENS], pages: "all" };
    expect(of("app/src/kit/button.tsx", "app/src/pages/task/a.tsx")).toEqual(
      every,
    );
    expect(of(OPENS)).toEqual(every);
  });

  it("are none for a change that draws nothing", () => {
    const none = { files: [], pages: [] };
    expect(of("src/a.ts", "app/src/pages/task/task.test.tsx")).toEqual(none);
  });
});
