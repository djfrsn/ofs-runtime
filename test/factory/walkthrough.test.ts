/**
 * The walkthrough of a changed page (`factory/walkthrough/`), without a browser: which changes
 * have one, how the implementer's steps are read, what the document holds, and that the command
 * ends well when it can record nothing. The recording itself is in
 * `test/browser/next/walkthrough.test.ts`, and the stages around it in
 * `test/runtime/own-factory-walkthrough.test.ts`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  documentOf,
  LARGEST,
  type Told,
} from "../../factory/walkthrough/document.mjs";
import { lastLines } from "../../factory/walkthrough/encode.mjs";
import {
  addressIn,
  MOST_STEPS,
  readWalkthrough,
  secondsOfStep,
} from "../../factory/walkthrough/steps.mjs";
import { htmlToText } from "../../src/documents/html-text.js";
import { git } from "../helpers/delivery.js";
import { pagesChanged, record } from "./walkthrough-kit.js";

let dir = "";
let repo = "";
let base = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-walkthrough-"));
  repo = join(dir, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "task");
  commit("README.md");
  base = git(repo, "rev-parse", "HEAD");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Commits a new version of a file. */
function commit(path: string) {
  mkdirSync(join(repo, path, ".."), { recursive: true });
  writeFileSync(join(repo, path), `${path} ${Date.now()}\n`);
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", path);
}

const OPEN = { open: "/workbench", caption: "The workbench" };

describe("factory/walkthrough/pages.mjs", () => {
  it.each([
    ["src/exec/graph.ts", "none"],
    ["ui/src/main.tsx", "none"],
    ["app/package.json", "none"],
    ["app/src/kit/button.test.tsx", "none"],
    ["app/src/test-setup.ts", "none"],
    ["app/src/kit/button.tsx", "changed"],
    ["app/src/kit/button.css", "changed"],
  ])("says of a change to %s: %s", (path, pages) => {
    commit(path);
    const began = performance.now();
    const r = pagesChanged(repo, dir, base);
    expect({ code: r.code, outputs: r.outputs }).toEqual({
      code: 0,
      outputs: { pages },
    });
    expect(performance.now() - began).toBeLessThan(5000);
  });

  it("lets the task go on when the files cannot be listed, and says why", () => {
    const r = pagesChanged(repo, dir, "0".repeat(40));
    expect(r.code).toBe(0);
    expect(r.outputs).toMatchObject({
      pages: "none",
      reason: expect.stringContaining("git could not list the changed files"),
    });
    expect(pagesChanged(repo, dir, "").outputs).toMatchObject({
      pages: "none",
      reason: expect.stringContaining("no base commit"),
    });
  });
});

describe("the steps of a walkthrough", () => {
  it("are read as they are given, with their captions and criteria", () => {
    const part = {
      role: "button",
      name: "Save",
      in: { role: "group", name: "Rest" },
    };
    const read = readWalkthrough({
      kind: "motion",
      steps: [
        { ...OPEN, criterion: "AC1" },
        { click: part, caption: "Save it", criterion: 2 },
        { type: { role: "textbox", name: "Name", text: "x" }, caption: "Name" },
        { press: "Enter", caption: "Done" },
        { wait: { role: "dialog", name: "Saved" }, caption: "It is saved" },
      ],
    });
    expect(read).toEqual({
      kind: "motion",
      notes: [],
      steps: [
        {
          act: "open",
          address: "/workbench",
          caption: "The workbench",
          criterion: "AC1",
        },
        { act: "click", part, caption: "Save it", criterion: "2" },
        {
          act: "type",
          part: { role: "textbox", name: "Name" },
          text: "x",
          caption: "Name",
        },
        { act: "press", key: "Enter", caption: "Done" },
        {
          act: "wait",
          part: { role: "dialog", name: "Saved" },
          caption: "It is saved",
        },
      ],
    });
  });

  it.each([
    [{ open: "https://example.invalid/", caption: "x" }],
    [{ open: "//example.invalid/", caption: "x" }],
    [{ open: "/\\example.invalid/", caption: "x" }],
    [{ click: { role: "button" }, caption: "x" }],
    [{ click: "Save", caption: "x" }],
    [{ open: "/", press: "Enter", caption: "x" }],
    [{ run: "alert(1)", caption: "x" }],
    ["open the page"],
  ])("keep one that cannot be read, as missing: %j", (step) => {
    const read = readWalkthrough({ steps: [OPEN, step] });
    expect(read?.steps[0]).not.toHaveProperty("missing");
    expect(read?.steps[1]?.missing).toMatch(/^the step could not be read: /);
    expect(read?.steps[1]).not.toHaveProperty("act");
  });

  it("are eight at most, and last 20 to 40 seconds together", () => {
    const read = readWalkthrough({
      steps: Array.from({ length: 9 }, () => OPEN),
    });
    expect(read?.steps).toHaveLength(MOST_STEPS);
    expect(read?.notes).toEqual(["Of 9 steps the first 8 are played."]);
    for (let count = 1; count <= MOST_STEPS; count++) {
      expect(count * secondsOfStep(count)).toBeGreaterThanOrEqual(20);
      expect(count * secondsOfStep(count)).toBeLessThanOrEqual(40);
    }
  });

  it.each([[undefined], [null], ["steps"], [[]], [{}], [{ steps: [] }]])(
    "are none in %j",
    (given) => expect(readWalkthrough(given)).toBeUndefined(),
  );

  it("name the made-up home's factories, tasks and gates by the names of its manifest", () => {
    const manifest = {
      factories: { storefront: { id: "storefront-1a" } },
      tasks: { completed: "t-1" },
      gates: { completedShip: "g-1" },
    };
    expect(
      addressIn(
        "/{factory.storefront}/tasks/{task.completed}?gate={gate.completedShip}",
        manifest,
      ),
    ).toBe("/storefront-1a/tasks/t-1?gate=g-1");
    expect(() => addressIn("/{factory.moon}/tasks", manifest)).toThrow(
      "the made-up pages have no {factory.moon}",
    );
  });
});

describe("factory/walkthrough/record.mjs", () => {
  /** Runs it in the repository, which has no pages that could be built. */
  const recorded = (results: Parameters<typeof record>[0]["results"]) =>
    record({ cwd: repo, dir, base, results });

  it("ends well without a walkthrough, writes no document and leaves none of an earlier visit", () => {
    mkdirSync(join(repo, "test-output"));
    writeFileSync(join(repo, "test-output/walkthrough.html"), "an older one");
    const r = recorded([{ summary: "done" }]);
    expect(r.code, r.said).toBe(0);
    expect(r.outputs).toMatchObject({
      recorded: false,
      missing: ["the implementer gave no walkthrough with steps"],
    });
    expect(r.said).toContain("the implementer gave no walkthrough with steps");
    expect(r.document).toBeUndefined();
  });

  it("says in the document what could not be recorded, of the newest walkthrough that was given", () => {
    const walkthrough = (caption: string) => ({
      walkthrough: { steps: [{ ...OPEN, caption, criterion: "AC2" }] },
    });
    // The last visit corrected something else and gave none.
    const r = recorded([
      walkthrough("The first"),
      walkthrough("The <second>"),
      { summary: "a correction" },
    ]);
    expect(r.code, r.said).toBe(0);
    expect(r.outputs.recorded).toBe(false);
    expect(r.outputs.missing).toEqual([
      "The walkthrough could not be recorded: the packages of app/ are not installed",
    ]);
    expect(r.document).toContain("There is no recording.");
    expect(r.document).toContain("the packages of app/ are not installed");
    expect(r.document).toContain("The &lt;second&gt; <strong>AC2</strong>");
    expect(r.document).not.toContain("The first");
    expect(r.document).toContain(git(repo, "rev-parse", "HEAD"));
    expect(r.outputs.bytes).toBe(Buffer.byteLength(r.document ?? ""));
  });

  // The document may be published.
  it("names no folder of this machine when a build fails", () => {
    mkdirSync(join(repo, "app/node_modules/vite"), { recursive: true });
    writeFileSync(join(repo, "app/node_modules/vite/package.json"), "{}");
    mkdirSync(join(repo, "scripts"));
    writeFileSync(
      join(repo, "scripts/build-app.mjs"),
      `import { homedir } from "node:os";
console.error("npm --prefix " + process.cwd() + "/app --cache " + homedir() + "/.npm by " + process.execPath + " exited with 1");
process.exit(1);`,
    );
    const r = recorded([{ walkthrough: { steps: [OPEN] } }]);
    expect(r.code, r.said).toBe(0);
    const said =
      "The walkthrough could not be recorded: npm --prefix ./app --cache ~/.npm by node exited with 1";
    expect(r.outputs.missing).toEqual([said]);
    expect(r.said).toContain(said);
    expect(r.document).toContain(said);
  });
});

describe("what ffmpeg said", () => {
  it("is cut between lines and never inside a path, which could then not be replaced", () => {
    const path = "/home/somebody/work/pictures/00001.jpg";
    const first = `${path}: no such file`;
    for (let length = 1; length <= 400; length++) {
      const last = "x".repeat(length);
      const said = lastLines(`an older line\n${first}\n${last}\n`);
      // The last line whole, and before it the line with the path whole or not at all.
      expect(
        ["", "an older line\n"].flatMap((older) => [
          `${older}${first}\n${last}`,
          last,
        ]),
      ).toContain(said);
      if (length > 300) expect(said).toBe(last);
    }
    // One line that is longer than what is kept.
    const long = `${path}: ${"x".repeat(290)}`;
    expect(lastLines(long)).toBe(long);
    expect(lastLines("no codec\n")).toBe("no codec");
  });
});

/** What was made of a moving walkthrough, with `more` in place of its parts. */
const told = (more: Partial<Told>): Told => ({
  kind: "motion",
  steps: [
    { caption: "It opens", act: "open", address: "/workbench", at: 0 },
    { caption: "It moves", act: "press", key: "Enter", at: 65.2 },
  ],
  commit: "c".repeat(40),
  base: "b".repeat(40),
  by: "ffmpeg",
  rate: 60,
  pictures: 1200,
  dropped: 3,
  seconds: 20,
  ...more,
});

describe("the document", () => {
  /** A file of `size` bytes. */
  const file = (name: string, size: number) => {
    const path = join(dir, name);
    writeFileSync(path, Buffer.alloc(size, 7));
    return path;
  };
  it("holds both passes of a moving walkthrough, how many pictures were dropped, and when each step begins", () => {
    const type = "video/mp4";
    const text = documentOf(
      told({
        videos: [
          { file: file("a.mp4", 90), type, rate: 60, slower: 1 },
          { file: file("b.mp4", 90), type, rate: 60, slower: 4 },
        ],
      }),
    );
    expect(text.match(/<video controls/g)).toHaveLength(2);
    expect(text).toContain("Once more, at 1/4 of the speed");
    expect(text).toContain("20 seconds at 60 pictures a second");
    expect(text).toContain("3 of 1200 pictures were dropped");
    expect(text).toContain("<time>0:00</time> It opens");
    expect(text).toContain("<time>1:05</time> It moves");
    expect(text).not.toContain("<script");
    // What a stage of an agent is given of it: the words, and nothing of the files.
    const words = htmlToText(text);
    expect(words).toContain("It moves");
    expect(words).not.toContain("base64");
    expect(words.length).toBeLessThan(1000);
  });

  it("shows a picture of each step without a recording, and leaves out what would make it too large", () => {
    const steps = told({}).steps.map((step, index) => ({
      ...step,
      picture: file(`${index}.jpg`, 500_000),
    }));
    const still = {
      address: "/workbench",
      before: file("was.webp", 400_000),
      after: file("is.webp", 400_000),
    };
    const all = documentOf(
      told({
        steps,
        stills: [{ ...still, before: file("w", 9), after: file("i", 9) }],
      }),
    );
    expect(all.match(/<img /g)).toHaveLength(4);
    const fewer = documentOf(told({ steps, stills: [still] }));
    expect(fewer.match(/<img /g)).toHaveLength(2);
    expect(fewer).toContain("The stills are left out");
    const none = documentOf(
      told({
        steps: steps.map((step) => ({
          ...step,
          picture: file("big.jpg", 1_500_000),
        })),
        stills: [still],
      }),
    );
    expect(none).not.toContain("<img ");
    expect(none).toContain("The pictures of the steps are left out");
    for (const text of [all, fewer, none])
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(LARGEST);
  });
});
