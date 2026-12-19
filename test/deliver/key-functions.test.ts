/**
 * The key functions of a change, checked against the delivered commit (docs/delivery.md): the
 * path is a file of that commit and the file holds the name as a whole word. An entry that does
 * not check out names itself, so the agent can correct it; one that does is a link to its line.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkKeyFunctions,
  fileLink,
  plainPath,
  wholeWordLine,
} from "../../src/deliver/key-functions.js";
import { toolRunner } from "../../src/deliver/target.js";
import { git } from "../helpers/delivery.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();

/** A repository with one commit holding `greet.js`, and the hash of that commit. */
function repoWithGreet() {
  const dir = temp("repo");
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(
    join(dir, "greet.js"),
    "// the greeting\nexport function greet(name) {\n  return `hi ${name}`;\n}\n",
  );
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  return { dir, commit: git(dir, "rev-parse", "HEAD") };
}

const check = (
  repo: { dir: string; commit: string },
  entries: Array<{ path: string; name: string; why: string }>,
) =>
  checkKeyFunctions({
    entries,
    git: "git",
    dir: repo.dir,
    commit: repo.commit,
    run: toolRunner(process.env),
  });

describe("a key function checked against the delivered commit", () => {
  it("is the line of the file that holds the name as a whole word", async () => {
    const repo = repoWithGreet();
    expect(
      await check(repo, [
        { path: "greet.js", name: "greet", why: "the greeting" },
      ]),
    ).toEqual([
      { path: "greet.js", name: "greet", why: "the greeting", line: 2 },
    ]);
  });

  it("fails with a message that names an entry the commit does not hold", async () => {
    const repo = repoWithGreet();
    const result = await check(repo, [
      { path: "greet.js", name: "greet", why: "the greeting" },
      { path: "nowhere.js", name: "greet", why: "not a file" },
      { path: "greet.js", name: "farewell", why: "not in the file" },
    ]);
    expect(result).toMatchObject({ problems: expect.any(Array) });
    if (!("problems" in result)) return;
    expect(result.problems).toHaveLength(2);
    expect(result.problems[0]).toContain('"greet" in "nowhere.js"');
    expect(result.problems[0]).toContain("not a file of the delivered commit");
    expect(result.problems[1]).toContain('"farewell" in "greet.js"');
    expect(result.problems[1]).toContain("whole word");
  });

  it("refuses a path the runtime does not look up or link to", async () => {
    const repo = repoWithGreet();
    const result = await check(repo, [
      { path: "../outside.js", name: "greet", why: "outside the repository" },
    ]);
    expect(JSON.stringify(result)).toContain("does not link to");
  });
});

describe("the pieces of the check", () => {
  it("reads a name as a whole word only", () => {
    expect(
      wholeWordLine("const greeting = 1;\nconst greet = 2;", "greet"),
    ).toBe(2);
    expect(wholeWordLine("greet_more\n", "greet")).toBeUndefined();
    expect(wholeWordLine("a.greet(1)", "greet")).toBe(1);
  });

  it("takes a plain relative path and nothing else", () => {
    expect(plainPath("src/deliver/pr.ts")).toBe(true);
    expect(plainPath("/etc/passwd")).toBe(false);
    expect(plainPath("src/../../x.ts")).toBe(false);
    expect(plainPath("-x.ts")).toBe(false);
    expect(plainPath("a file.ts")).toBe(false);
  });

  it("builds a permalink with the commit's full hash, or none without a host", () => {
    const commit = "b".repeat(40);
    expect(fileLink("github.com/a/b", commit, "src/x y.ts", 3)).toBeUndefined();
    expect(fileLink("github.com/a/b", commit, "src/x.ts", 3)).toBe(
      `https://github.com/a/b/blob/${commit}/src/x.ts#L3`,
    );
    expect(fileLink(undefined, commit, "src/x.ts", 3)).toBeUndefined();
  });
});
