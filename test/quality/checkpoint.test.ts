/**
 * The check behind each turn of the implementer (`quality/checkpoint.ts`): which tests a change gets
 * before its review, and that the rest is left to the landing and to main. The command runs in a
 * small repository whose scripts say what they were given.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  browserTestsOf,
  browserTestsOfPage,
  changedFiles,
  testsReaching,
} from "../../quality/moved-tests.ts";
import { git } from "../helpers/delivery.js";
import { copyRepo } from "../helpers/repo-template.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const NEXT = "test/browser/next";

const says = (name: string) =>
  `node -e "console.log('ran', '${name}', ...process.argv.slice(1))" --`;
const manifest = (name: string) =>
  JSON.stringify({
    scripts: {
      "check:delivery": says("quick"),
      test: says(name),
      "test:browser": says("browser"),
    },
  });

function workspace() {
  const repo = copyRepo(temp("checkpoint"), {
    "package.json": manifest("root"),
    "app/package.json": manifest("app"),
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": 'export { a } from "./a.js";\n',
    "docs/start.md": "old\n",
    "app/src/pages/inbox/inbox.tsx": "export const Inbox = 1;\n",
    "app/src/pages/inbox/inbox.test.tsx": 'import "./inbox";\n',
    "test/a.test.ts": 'import "../src/a.js";\n',
    "test/b.test.ts": 'import "../src/b.js";\n',
    "test/other.test.ts": "",
    [`${NEXT}/inbox.test.ts`]: "",
    [`${NEXT}/inbox-act.test.ts`]: "",
    [`${NEXT}/tasks.test.ts`]: "",
  });
  const base = git(repo, "rev-parse", "HEAD");
  const run = () => {
    const ran = spawnSync(
      process.execPath,
      [join(ROOT, "quality/checkpoint.ts")],
      {
        cwd: repo,
        encoding: "utf8",
        env: { ...process.env, OFS_TASK_BASE: base },
      },
    );
    expect(ran.status, ran.stderr).toBe(0);
    return ran.stdout.split(/\r?\n/).filter((line) => line.startsWith("ran "));
  };
  return { repo, base, run };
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

  it("AC7: runs the browser tests of a page the change touches, and of no other", () => {
    const { repo, run } = workspace();
    const page = "app/src/pages/inbox/inbox.tsx";
    writeFileSync(join(repo, page), "export const Inbox = 2;\n");
    expect(run()).toEqual([
      "ran quick",
      "ran app --maxWorkers=4 src/pages/inbox/inbox.test.tsx",
      `ran browser ${NEXT}/inbox-act.test.ts ${NEXT}/inbox.test.ts`,
    ]);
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

/** Browser tests of what every page has, or of the parts on the workbench: they run after the merge. */
const OF_NO_PAGE =
  /^(?:arrows|change|checkpoints-pane|controls|data-parts|factory-numbers|first-load|first-run|load|new-build|no-ring|phone-width|sections|shell|shortcuts|walkthrough|workbench)(?:-(?:closing|dark|dark-second|keyboard|motion|moves|second|states|toasts))?$/;

describe("the browser tests of a page", () => {
  const files = readdirSync(join(ROOT, NEXT)).map((name) => `${NEXT}/${name}`);

  it("AC7: are there for every page of the control room", () => {
    const pages = readdirSync(join(ROOT, "app/src/pages"), {
      withFileTypes: true,
    }).filter((entry) => entry.isDirectory());
    expect(pages.length).toBeGreaterThan(5);
    for (const { name } of pages)
      expect(browserTestsOfPage(files, name), name).not.toEqual([]);
    // A test that begins with no page's name is given to its pages in quality/moved-tests.ts.
    const claimed = new Set(
      pages.flatMap(({ name }) => browserTestsOfPage(files, name)),
    );
    const nobodys = files.filter(
      (file) => file.endsWith(".test.ts") && !claimed.has(file),
    );
    expect(
      nobodys.filter((file) => !OF_NO_PAGE.test(basename(file, ".test.ts"))),
    ).toEqual([]);
  });

  it("AC7: are also those that are named after what they show", () => {
    const run = browserTestsOf(files, ["app/src/pages/task/closed-gates.tsx"]);
    for (const name of ["closed-gates", "path", "act-task", "task-visit"])
      expect(run).toContain(`${NEXT}/${name}.test.ts`);
    expect(run).not.toContain(`${NEXT}/loop-new.test.ts`);
  });

  it("are not those of a page whose name begins the same, and a changed one is among them", () => {
    const own = `${NEXT}/shell.test.ts`;
    const run = browserTestsOf(files, ["app/src/pages/task/task.tsx", own]);
    expect(run).toContain(`${NEXT}/task-visit.test.ts`);
    expect(run).not.toContain(`${NEXT}/tasks.test.ts`);
    expect(run).toContain(own);
    expect(browserTestsOf(files, ["app/src/kit/button.tsx"])).toEqual([]);
  });
});
