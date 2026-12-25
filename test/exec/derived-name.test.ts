/**
 * The name a task gets from its request when nobody gave one (`src/exec/derived-name.ts`,
 * D-task-title-1): the rule as a table of cases, the requests this repository's own issue writers
 * make among them.
 */
import { describe, expect, it } from "vitest";
import { itemsOf } from "../../factory/poll/issues.mjs";
import { derivedName } from "../../src/exec/derived-name.js";
import { decide } from "../../quality/browser-issue.ts";
import { FIX_LABEL } from "../../quality/fix-issue.ts";
import { guaranteeIssue } from "../../quality/guarantee-issue.ts";
import { fixIssue, suiteIssue } from "../../quality/time-issue.ts";

const LONG =
  "Every task has a title: one short statement of what it is about, so a person can tell tasks apart.";

describe("the name derived from a request", () => {
  it.each([
    // The first sentence, line or heading.
    ["Fix login", "Fix login"],
    ["The login fails. It says 401.", "The login fails"],
    ["Why does the login fail? It says 401.", "Why does the login fail?"],
    ["Fix login\nIt says 401.", "Fix login"],
    ["Fix login\r\n\r\nIt says 401.", "Fix login"],
    ["# Fix login\nit says 401", "Fix login"],
    ["\n\n## Fix login ##\n\nIt says 401.", "Fix login"],
    [
      "The login fails\nwhen it is late. Mend it.",
      "The login fails when it is late",
    ],
    ["Do the following:\n\n- one", "Do the following"],
    // A full stop that ends no sentence.
    [
      "Move to 7.1.x in app/package.json, e.g. today. Then test.",
      "Move to 7.1.x in app/package.json, e.g. today",
    ],
    // The marks of Markdown.
    ["1. **The menu** has a _new_ item", "The menu has a new item"],
    ["> - [ ] Fix *login*", "Fix login"],
    ["Add `ofs models <adapter>`. It lists.", "Add ofs models <adapter>"],
    [
      "Keep `a. b` and `**/*.ts` in snake_case_name",
      "Keep a. b and **/*.ts in snake_case_name",
    ],
    ["See [the plan](https://example.test/plan) first", "See the plan first"],
    ["**Fix `login`** now", "Fix login now"],
    // Lines without words come before it.
    ["https://example.test/issues/7\n\nFix login", "Fix login"],
    ["```sh\nnpm test\n```\n\nFix login", "Fix login"],
    ["<!-- a note\nof two lines -->\n---\nFix login", "Fix login"],
    ["![a picture](https://example.test/a.png)\nFix login", "Fix login"],
    [
      "Fix the login page\nhttps://example.test/issues/42",
      "Fix the login page",
    ],
    [
      "Fix the login page\nhttps://example.test/a\nand more",
      "Fix the login page",
    ],
    // A label or a greeting, unless there is nothing else.
    ["## Summary\n\nThe login fails. It says 401.", "The login fails"],
    ["Context:\nThe login fails", "The login fails"],
    ["**Problem**\n\nThe login fails", "The login fails"],
    ["Hi! Please fix login. Thanks!", "Please fix login"],
    ["Refactor\n\nhttps://example.test/a", "Refactor"],
    ["Refactor. https://example.test/a", "Refactor"],
    ["\u4fee\u590d\u767b\u5f55\n\nMore about it.", "\u4fee\u590d\u767b\u5f55"],
    // Names of files that look like marks.
    [
      "Move __init__.py and delete *.log and *.tmp files",
      "Move __init__.py and delete *.log and *.tmp files",
    ],
    // Who asked is not what for.
    ["Asked for by the owner on 2026-12-25. Show a title.", "Show a title"],
    ["Asked for by the owner.\n\nShow a title.", "Show a title"],
    [
      'Asked for by the owner: "we need a title. now there is none"',
      "we need a title",
    ],
    ["Reported by CI: `npm test` is red", "npm test is red"],
    ["Show a title. Asked for by the owner.", "Show a title"],
    // Other text.
    [
      "Corrige l\u2019\u00e9cran d\u2019accueil. Merci.",
      "Corrige l\u2019\u00e9cran d\u2019accueil",
    ],
    ["Fix\u2028the\u202elogin\tnow", "Fix the login now"],
  ])("of %j is %j", (request, name) => {
    expect(derivedName(request)).toBe(name);
  });

  it.each([
    "",
    " \n\t\n",
    "https://example.test/issues/7",
    "<https://example.test/issues/7>",
    "[https://example.test/a](https://example.test/a)",
    "`npm test`",
    "```sh\nnpm test\n```",
    "~~~\nnever closed",
    "<!-- only a note -->",
    "---",
    "42.",
    "Asked for by the owner.",
    "Asked for by the owner. https://example.test/a",
    "Asked for by the owner: https://example.test/a",
  ])("of %j is none", (request) => {
    expect(derivedName(request)).toBeUndefined();
  });

  it("is cut after a word to at most 80 characters, and a word too long is cut itself", () => {
    expect(derivedName(LONG)).toBe(
      "Every task has a title: one short statement of what it is about, so a person…",
    );
    // Exactly as long as it may be, and one more.
    const fits = `${"word ".repeat(15)}words`;
    expect(derivedName(fits)).toBe(fits);
    expect(derivedName(`${fits}s`)).toBe(`${"word ".repeat(15).trim()}…`);
    const name = derivedName("\u{1f9ea}".repeat(5) + "x".repeat(200)) ?? "";
    expect([...name]).toHaveLength(80);
    expect(name).toMatch(/x\u2026$/);
  });

  it("is found at once in a request of any size", () => {
    for (const part of ["`", "<!--", "[", "**a", "a. `", "word\n", "> "])
      expect(() => derivedName(part.repeat(200_000))).not.toThrow();
  });
});

describe("the names of this repository's own issues", () => {
  const RUN = "https://example.test/runs/1";
  const PIN = {
    job: "tests",
    margin: 0.25,
    fileSeconds: 32,
    totalSeconds: 100,
  };
  const took = {
    median: 40,
    lowest: 39,
    highest: 41,
    runs: [{ url: RUN, started: "2026-01-01T00:00:00Z", seconds: 40 }],
  };
  const run = {
    id: 5,
    event: "push",
    conclusion: null,
    head_sha: "c5",
    created_at: "2026-01-01T10:05:00Z",
    html_url: RUN,
  };
  const red = decide({
    colour: "red",
    id: "5",
    runs: [run],
    open: [],
    failures: [],
  });
  const browser = "issue" in red ? red.issue : undefined;
  const guarantee = guaranteeIssue(
    {
      id: "many-tasks",
      kind: "stress",
      status: "broken",
      says: "Many tasks run side by side.",
      measured: 26.4,
      limit: 240,
      unit: "s",
      message: "it broke",
      command: "node stress/many-tasks.mjs",
    },
    RUN,
  );

  it.each([
    [
      fixIssue(
        "gate-linux",
        { name: "test/exec/slow.test.ts", took },
        PIN,
        RUN,
      ),
    ],
    [suiteIssue("gate-linux", took, { slow: [], worked: [] }, PIN, RUN)],
    [guarantee],
    [browser],
  ])(
    "are their titles, and their requests give the same without one (%#)",
    (issue) => {
      if (issue === undefined) throw new Error("the writer made no issue");
      const [item] = itemsOf([
        {
          number: 9,
          ...issue,
          html_url: "https://example.test/issues/9",
          author_association: "OWNER",
          labels: [FIX_LABEL],
        },
      ]);
      expect(item?.title).toBe(issue.title);
      expect(derivedName(item?.request ?? "")).toBe(issue.title);
      // The text of the issue alone says something too: its marker is no words.
      expect(derivedName(issue.body)).toMatch(/^\p{L}.{10,}/u);
    },
  );
});
