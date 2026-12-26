// @module-tag ordinary
/**
 * The browser tests that walk every section, state or page, or hold words several pages say
 * (quality/walking-tests.ts): each says so at its top, and a change runs those it can break. That the
 * checkpoint runs them, and fails with them, is in `checkpoint.test.ts`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type Change,
  saidToWalk,
  WALKS,
  walkingTestsOf,
  walksBy,
} from "../../quality/walking-tests.ts";
import { SECTIONS } from "../browser/next/sections.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const SUITE = new Map(
  readdirSync(join(ROOT, "test/browser"), {
    recursive: true,
    encoding: "utf8",
  })
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => `test/browser/${name.replaceAll("\\", "/")}`)
    .map((file) => [file, readFileSync(join(ROOT, file), "utf8")]),
);

const ALL = {
  sections: SECTIONS.map(({ id }) => id),
  pages: readdirSync(join(ROOT, "app/src/pages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name),
};

/** The files among `tests` that walk the whole workbench and do not say so, each with how. */
const unsaid = (tests: ReadonlyMap<string, string>) =>
  [...tests].flatMap(([file, text]) => {
    const how = walksBy(text, ALL);
    return how === undefined || saidToWalk(text) !== undefined
      ? []
      : [`${file}: ${how}`];
  });

describe("a browser test that walks the whole workbench", () => {
  it("AC5: says so in a line at its top", () => {
    expect(
      unsaid(SUITE),
      `this browser test goes over every section or state, so a change far from it can break it: put the line \`// @walks <kinds>\` at its top, with one or more of ${Object.keys(WALKS).join(", ")} (docs/quality.md, "The tests that walk everything")`,
    ).toEqual([]);
  });

  it("names only kinds there are, and each kind has a test", () => {
    const said = [...SUITE.values()].flatMap((text) => saidToWalk(text) ?? []);
    expect([...new Set(said)].toSorted()).toEqual(
      Object.keys(WALKS).toSorted(),
    );
    for (const [file, text] of SUITE)
      expect(saidToWalk(text)?.length, file).not.toBe(0);
  });

  it.each([
    ["the suite's list", 'import { SECTIONS } from "./sections.js";'],
    [
      "its check of a state",
      'import {\n  everyState,\n} from "./every-state.js";',
    ],
    ["the workbench's links", 'page.locator(".bench-nav a").all()'],
    ["the frame's links", 'getByRole("link", { name: "All states" })'],
    [
      "the page's samples",
      'import { EACH } from "../../../app/src/kit/now-samples.js";',
    ],
    [
      "the page's own states",
      'import { BENCH } from "../../../app/src/pages/task/task.bench.js";',
    ],
    ["every section by hand", JSON.stringify(ALL.sections)],
    [
      "states of every page by hand",
      JSON.stringify(ALL.pages.map((page) => `${page}/long-names`)),
    ],
  ])("AC5: is named when it has %s and no line", (_, code) => {
    const file = "test/browser/next/new.test.ts";
    expect(unsaid(new Map([[file, code]]))).toEqual([
      expect.stringContaining(file),
    ]);
    const said = `// @module-tag ordinary\n// @walks sections\n${code}`;
    expect(unsaid(new Map([[file, said]]))).toEqual([]);
    // Further down it is no line at the top.
    const late = `import { it } from "vitest";\n// @walks sections\n${code}`;
    expect(unsaid(new Map([[file, late]]))).toHaveLength(1);
  });

  it("is not one that looks at a few sections or takes a type", () => {
    const few = `import type { DrawnSection } from "./sections.js";
      // It is not in "./every-state.js" and has no "All states".
      for (const id of ["button", "tabs"]) await onSection(id, read);
      await page.locator(".bench-nav a").last().focus();
      await on("/workbench/shell?state=tasks/board", read);`;
    expect(walksBy(few, ALL)).toBeUndefined();
  });
});

const TESTS = new Map([
  ["sections", '// @walks sections states\nimport "x";'],
  ["moves", '// @walks sections\nimport "x";'],
  ["phone", '// @walks states\nimport "x";'],
  ["ring", '// @walks pages\nimport "x";'],
  [
    "risk",
    '// @walks words\n/** Only one reviewer looks. */\nimport "x";\n["Low", "No reviewer: the checks alone decide."]; /3 running/; /2 steps left/; /^It changes package\\.json, which this factory lists/;',
  ],
  ["task", '"No reviewer: the checks alone decide."'],
]);
const of = (...changes: Change[]) => walkingTestsOf(TESTS, changes);
const edited = (file: string, before = "a", after = "b"): Change => ({
  file: `app/src/${file}`,
  before,
  after,
});
const added = (file: string): Change => ({
  ...edited(file),
  before: undefined,
});
const removed = (file: string): Change => ({
  ...edited(file),
  after: undefined,
});

describe("the walking tests a change runs", () => {
  const SECTIONS_WALK = ["moves", "sections"];
  const STATES_WALK = ["phone", "sections"];

  it.each([
    ["a section that is added", added("kit/drafts.bench.tsx")],
    ["a section or a state of one", edited("kit/tabs.bench.tsx")],
    ["a section of the frame", edited("shell/runner-acts.bench.tsx")],
    ["the samples a state is made of", edited("kit/now-samples.ts")],
    ["the workbench itself", edited("workbench/bench.tsx")],
    ["a component that is added", added("kit/elapsed.tsx")],
    ["a component that is removed", removed("kit/elapsed.tsx")],
    [
      "a component more in a file",
      edited(
        "kit/now.tsx",
        "export const Now = 1;",
        "export const Now = 1;\nexport function NowCard() {}",
      ),
    ],
  ])("AC1: every section for %s", (_, change) => {
    expect(of(change)).toEqual(SECTIONS_WALK);
  });

  it.each([
    "pages/tasks/tasks.bench.ts",
    "pages/task/seed-elapsed.ts",
    "pages/benchmarks/verdict-seed.ts",
    "plans/seed-board.ts",
    "shell/seed-factories.ts",
    "data/made-up.ts",
    "data/made-up-pulls.ts",
  ])("AC2: every state for what holds the states of a page: %s", (file) => {
    expect(of(edited(file))).toEqual(STATES_WALK);
  });

  it("AC2: each file of the page that exports states is known by its name", () => {
    const files = readdirSync(join(ROOT, "app/src"), {
      recursive: true,
      encoding: "utf8",
    })
      .map((name) => name.replaceAll("\\", "/"))
      .filter((name) => /(?<!\.test)\.tsx?$/.test(name))
      .filter((name) =>
        /^export const (?:\w+_STATES|BENCH|SEEDS|SECTIONS)\b/m.test(
          readFileSync(join(ROOT, "app/src", name), "utf8"),
        ),
      );
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((file) => of(edited(file)).length === 0)).toEqual([]);
  });

  it("every page when the list of the pages changes, and all but the words for a new page", () => {
    expect(of(edited("shell/address.ts"))).toEqual(["ring"]);
    expect(of(added("pages/plans/plans.bench.ts"))).toEqual([
      "moves",
      "phone",
      "ring",
      "sections",
    ]);
  });
});

/** A source with a comment, or a line that ends in one, between two functions. */
const source = (said: string) =>
  `function a() {}\n${said}function b(n) {\n  return <b>{n}</b>;\n}`;

describe("the walking tests a change of words runs", () => {
  it.each([
    [
      "a sentence with words put before it",
      'low: "The checks alone decide.",',
      'low: "Nobody: the checks alone decide.",',
    ],
    [
      "a sentence with a value in it",
      "`It changes ${path}, which this factory lists.`",
      "`It changes ${path}, a listed path.`",
    ],
    [
      "words between tags, over two lines",
      "<p>\n  No reviewer: the\n  checks alone decide.\n</p>",
      "<p>Nobody looks.</p>",
    ],
    ["a single word", 'low: "Low"', 'low: "Small"'],
    [
      "a count before a word in small letters",
      'running: "running"',
      'running: "at work"',
    ],
    [
      "a word after a value",
      '`${n} ${n === 1 ? "step" : "steps"} left`',
      '`${n} ${n === 1 ? "step" : "steps"} to go`',
    ],
    [
      "a sentence that gets words after its value",
      "`It changes package.json, which ${who}.`",
      "`It changes package.json, which ${who}, as you know.`",
    ],
    [
      "a sentence that gets words before its value",
      "`${n} steps left`",
      "`Only ${n} steps left`",
    ],
    [
      "a sentence of a template with braces in its value",
      "`It changes ${of({ path })}, which this factory lists.`",
      "`It changes ${of({ path })}, a listed path.`",
    ],
    [
      "a sentence that stands in a value of a template",
      '`${on ? "The checks alone decide." : "Two look."} ${HELD}`',
      '`${on ? "Nobody decides." : "Two look."} ${HELD}`',
    ],
    [
      "a sentence of a template within a template",
      "`${on ? `The checks alone decide ${what}.` : none} ${HELD}`",
      "`${on ? `Nobody decides ${what}.` : none} ${HELD}`",
    ],
    [
      "a sentence in single quotes",
      "low: 'The checks alone decide \"it\".',",
      "low: 'Nobody decides \"it\".',",
    ],
    [
      "a sentence after a pattern with a quote in it",
      'const FENCE = /^[`"]{3}/;\nconst low = "The checks alone decide.";',
      'const FENCE = /^[`"]{3}/;\nconst low = "Nobody decides.";',
    ],
  ])("AC3: the test that asserts %s", (_, before, after) => {
    const file = "pages/task/risk-words.ts";
    expect(of(edited(file, before, after))).toEqual(["risk"]);
    // It stands there as before: only something beside it changed.
    expect(of(edited(file, before, `${before}\nconst more = 1;`))).toEqual([]);
  });

  it.each([
    "/** Only one reviewer looks. */",
    "const n = 1; // Only one reviewer looks.",
  ])("AC3: not the test that has the words in a comment alone: %s", (said) => {
    const tests = new Map([["risk", `// @walks words\n${said}`]]);
    const change = edited("kit/a.ts", '"Only one reviewer looks."', '"Two."');
    expect(walkingTestsOf(tests, [change])).toEqual([]);
  });

  it.each([
    ["a line of its own", "// The checks alone decide.\n"],
    ["a block before a function", "/** The checks alone decide. */\n"],
    ["the end of a line", "const n = 1; // The checks alone decide.\n"],
    ["a value of a template", "`a ${/* The checks alone decide. */ n}`;\n"],
  ])("AC3: none for an edit of a comment alone, as %s", (_, comment) => {
    const before = source(comment);
    const after = source(comment.replace("The checks alone", "Nobody will"));
    // Also in a file whose every other change runs the tests that walk the sections.
    for (const file of ["kit/tabs.tsx", "kit/tabs.bench.tsx"])
      expect(of(edited(file, before, after))).toEqual([]);
  });

  it("AC3: none for a comment that comes or goes in a bench file", () => {
    const bare = "const A = () => (\n  <b>\n    {n}\n  </b>\n);\nrun(a);";
    const more =
      "const A = () => (\n  <b>\n    {/* It is\n bold. */}\n    {n}\n  </b>\n);\nrun(a /* first */); // Now.";
    expect(of(edited("kit/tabs.bench.tsx", bare, more))).toEqual([]);
    expect(of(edited("kit/tabs.bench.tsx", more, bare))).toEqual([]);
  });

  it("AC3: none for a comment after a pattern that is returned", () => {
    const before =
      'const f = (s) => {\n  return /[",`]/.test(s);\n};\n// It is "Low".\n';
    const after = before.replace("Low", "Small");
    expect(of(edited("pages/a.ts", before, after))).toEqual([]);
  });

  it("AC1: a test holds a sentence that stands after two slashes in a string", () => {
    const tests = new Map([["risk", '// @walks words\n"See // two of us."']]);
    const change = edited("kit/a.ts", "`${n} two of us`", "`${n} three`");
    expect(walkingTestsOf(tests, [change])).toEqual(["risk"]);
  });

  it("AC1: the sentences in the switch of the complaints are read", () => {
    const file = "pages/automations/switch.tsx";
    const before = readFileSync(join(ROOT, "app/src", file), "utf8");
    const said = "New tasks ask their agents what slowed them down.";
    expect(before).toContain(said);
    const tests = new Map([["asks", `// @walks words\n"${said}"`]]);
    const change = edited(file, before, before.replace(said, "They ask."));
    expect(walkingTestsOf(tests, [change])).toEqual(["asks"]);
  });

  it.each([
    "src/exec/events.ts",
    "docs/quality.md",
    "factory/stages/implement.md",
    "quality/checkpoint.ts",
    "test/browser/next/sections-kit.ts",
    "app/vite.config.ts",
    "app/src/kit/now.test.tsx",
    "app/src/plans/plans.testing.tsx",
  ])("AC4: none for a change without page code: %s", (file) => {
    const before = '"No reviewer: the checks alone decide."';
    expect(of({ file, before, after: undefined })).toEqual([]);
    expect(of({ file, before: undefined, after: before })).toEqual([]);
  });

  it("none for a change of how a component is made", () => {
    const now = "export const Now = () => <b>{state}</b>;";
    expect(of(edited("kit/now.tsx", now, now.replaceAll("b>", "i>")))).toEqual(
      [],
    );
  });
});
