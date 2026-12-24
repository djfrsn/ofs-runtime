/**
 * The list of the tests that hold the whole repository to a rule (quality/repository-rules.ts) is
 * whole: a new test that lists files of the repository is in it, or is said not to be one. The
 * delivery's quick check runs that list, so a test that is missing there runs only later.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  looksLikeARule,
  NOT_A_RULE,
  REPOSITORY_RULES,
  rulesOf,
} from "../../quality/repository-rules.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The test files of the three suites, as paths from the repository's root. */
const tests = ["test", "app/src", "ui/src"]
  .flatMap((folder) =>
    readdirSync(join(ROOT, folder), {
      recursive: true,
      encoding: "utf8",
    }).map((name) => `${folder}/${name.replaceAll("\\", "/")}`),
  )
  .filter((file) => /\.test\.tsx?$/.test(file))
  .filter((file) => !/^test\/(?:real|browser)\//.test(file));

describe("the tests that hold the whole repository to a rule", () => {
  it("are listed in quality/repository-rules.ts, or said there not to be one", () => {
    const unlisted = tests.filter(
      (file) =>
        !(file in REPOSITORY_RULES) &&
        !(file in NOT_A_RULE) &&
        looksLikeARule(readFileSync(join(ROOT, file), "utf8")),
    );
    expect(
      unlisted,
      "this test lists files of the repository: if it holds the whole repository to a rule, add it to REPOSITORY_RULES in quality/repository-rules.ts, else to NOT_A_RULE there with the reason",
    ).toEqual([]);
  });

  it("are each there, once, in the suite that runs them", () => {
    const listed = Object.keys({ ...REPOSITORY_RULES, ...NOT_A_RULE });
    expect(listed.filter((file) => !existsSync(join(ROOT, file)))).toEqual([]);
    expect(listed.filter((file) => !tests.includes(file))).toEqual([]);
    expect(
      Object.keys(NOT_A_RULE).filter((file) => file in REPOSITORY_RULES),
    ).toEqual([]);
    const run = [
      ...rulesOf("."),
      ...rulesOf("app").map((file) => `app/${file}`),
      ...rulesOf("ui").map((file) => `ui/${file}`),
    ];
    expect(run.toSorted()).toEqual(Object.keys(REPOSITORY_RULES).toSorted());
  });

  it("are told by a listing beside a folder of the repository", () => {
    const list = "readdirSync(join(ROOT, folder))";
    expect(looksLikeARule(`new URL("..", import.meta.url); ${list}`)).toBe(
      true,
    );
    expect(looksLikeARule(`readdirSync(join("src", "pages"))`)).toBe(true);
    expect(looksLikeARule(`import.meta.glob("../pages/*/page.ts")`)).toBe(true);
    expect(looksLikeARule(`import.meta.glob<Page>("./*/page.ts")`)).toBe(true);
    expect(looksLikeARule(`readdirSync(temp("home"))`)).toBe(false);
    expect(looksLikeARule(`new URL("./a.json", import.meta.url)`)).toBe(false);
  });
});
