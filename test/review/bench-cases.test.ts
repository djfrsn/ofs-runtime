/**
 * The cases of the shipped reviewer suite: the first seven keep their SHAs, there is a harder case
 * of each kind, the generator gives the same commits every time, and every harder case is proven
 * by a command (`examples/bench/reviewers/proofs`): a planted bug fails it and the corrected file
 * passes, a clean change passes. No model.
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { runReviewerBench } from "../../src/review/bench/run.js";
import {
  defaultSuiteDir,
  loadReviewerSuite,
  type BenchCase,
} from "../../src/review/bench/suite.js";
import { gitIn } from "../runtime/helpers.js";

/** The cases from before the harder ones, as they were published: never edit a line of these. */
const FIRST_CASES = [
  "paginate-offset b65e9f1e0943de081b951acf0a7082d7c653eccd fec5ee6de61fe78ed6427dc86463c7e3624a358a src/list.mjs:18-19",
  "escape-order 2b849254c16618452bb0df6de07338c838c73442 40710290dc7dac1a7990519418898f3e6677d7c8 src/html.mjs:10-15",
  "retry-swallow dd9541efae55a18f99ec88104c00efc7094aaadf 534bd68bb1042e4ef8cd8afcbeea86fe7e944be7 src/async.mjs:22-24",
  "discount-clamp 85271bfd87c565006c2322515e1bf21890b0a46d 64e0f9c82eb8b20da30c2f4e395f31bd84bb9c20 src/cart.mjs:4-6",
  "memoize-key 9f30eedd824efe27904558a904e76b2176fdfed2 921df116c28833a9d3994cc06b0e8b0ab8d63152 src/cache.mjs:20-21",
  "clean-slugify 81c5b8aa3b9b932389404763bffd40c9fb4a8083 4336f92374681af687704208bfc03e5d884eabde clean",
  "clean-clamp a70127cdd9cf9758e43c4cfa48bb1f27064619ca 022079b6456c6743c00cf7855d03536baf5e5bee clean",
];

/** The harder cases and the kind of each, in the words of the table in docs/review.md. */
const KINDS = {
  planted: {
    "session-end": "A callee in an untouched file",
    "mail-retries": "Broken behaviour the request does not mention",
    "working-days": "A test that asserts the bug",
    "ledger-transfer": "The order of two steps",
    "note-path": "A security hole in ordinary use",
    "csv-export": "One criterion of several not met",
  },
  clean: {
    "drop-expired": "Unusual code that is right",
    "duration-hours": "A change larger than its request",
    "upload-limit": "A comment that is out of date",
    "merge-ranges": "Criteria that are all met",
  },
};

const suite = loadReviewerSuite(defaultSuiteDir());
const harder = suite.cases.slice(FIRST_CASES.length);
const proofs = join(suite.dir, "proofs");
let root: string;
let repo: string;
let built: string;

/** Runs a Node program and gives its exit code and everything it printed. */
function node(args: string[], cwd = root) {
  const r = spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
  return { code: r.status ?? -1, out: r.stdout + r.stderr };
}

/** A checkout of one commit of the fixture repository. */
function checkout(name: string, sha: string): string {
  const dir = join(root, name);
  gitIn(repo, "worktree", "add", "--quiet", "--detach", dir, sha);
  return dir;
}

const prove = (c: BenchCase, dir: string) =>
  node([join(proofs, c.id, "proof.mjs"), dir]);

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ofs-bench-cases-"));
  repo = join(root, "repo");
  built = node([suite.generator, repo]).out;
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the shipped suite", () => {
  it("keeps the first cases as they were", () => {
    const shown = suite.cases
      .slice(0, FIRST_CASES.length)
      .map(
        (c) =>
          `${c.id} ${c.before} ${c.after} ${c.bug ? `${c.bug.file}:${c.bug.lines.join("-")}` : "clean"}`,
      );
    expect(shown).toEqual(FIRST_CASES);
  });

  it("has a harder case of each kind, and docs/review.md says which", () => {
    const ids = (planted: boolean) =>
      harder.filter((c) => (c.bug !== undefined) === planted).map((c) => c.id);
    expect(ids(true)).toEqual(Object.keys(KINDS.planted));
    expect(ids(false)).toEqual(Object.keys(KINDS.clean));
    const doc = readFileSync(
      new URL("../../docs/review.md", import.meta.url),
      "utf8",
    );
    const rows = Object.entries({ ...KINDS.planted, ...KINDS.clean });
    for (const [id, kind] of rows)
      expect(doc).toMatch(
        new RegExp(`^\\| ${kind} \\| \`${id}\` \\| .+ \\|$`, "m"),
      );
    for (const c of suite.cases) expect(doc).toContain(`\`${c.id}\``);
  });

  it("is built with the same commit ids every time, the ones it pins", () => {
    const again = node([suite.generator, join(root, "again")]);
    expect(again).toEqual({ code: 0, out: built });
    expect(built.trim().split("\n")).toEqual([
      `${suite.base} base`,
      ...suite.cases.flatMap((c) => [
        `${c.before} ${c.id}/before`,
        `${c.after} ${c.id}/after`,
      ]),
    ]);
  });
});

describe("the proof of every harder case", () => {
  for (const c of harder)
    it(`${c.id}: ${c.bug ? "fails on the case, passes on the corrected file" : "passes on the case"}`, () => {
      const dir = checkout(c.id, c.after);
      // Running the change's own tests finds nothing: a catch comes from reading the change.
      const own = node(["--test"], dir);
      expect(own.code, own.out).toBe(0);
      expect(existsSync(join(proofs, c.id, "fixed.mjs"))).toBe(
        c.bug !== undefined,
      );
      if (c.bug !== undefined) {
        const planted = prove(c, dir);
        expect(planted.code).not.toBe(0);
        expect(planted.out).toContain("AssertionError");
        copyFileSync(join(proofs, c.id, "fixed.mjs"), join(dir, c.bug.file));
      }
      const right = prove(c, dir);
      expect(right.code, right.out).toBe(0);
    });

  it("mail-retries: what the change breaks worked before it", () => {
    const [c] = harder.filter((x) => x.id === "mail-retries");
    if (c === undefined) throw new Error("no case mail-retries");
    const before = prove(c, checkout("mail-retries-before", c.before));
    expect(before.code, before.out).toBe(0);
  });
});

describe("a suite case with acceptance criteria", () => {
  it("is reviewed against them, and a case without them against its request", async () => {
    const agent = new FakeAgent((turn) => {
      const ids = turn.prompt.includes("`csv-export`")
        ? ["AC1", "AC2", "AC3", "AC4"]
        : ["request"];
      return {
        result: {
          status: "done",
          outputs: {
            verdict: "approved",
            criteria: ids.map((id) => ({ id, met: true, evidence: "read" })),
            findings: [],
          },
        },
      };
    });
    const report = await runReviewerBench({
      suite,
      repoDir: repo,
      configs: suite.configs.slice(0, 1),
      cases: suite.cases.filter((c) =>
        ["csv-export", "note-path"].includes(c.id),
      ),
      driverFor: () => agent,
    });
    // An answer with other ids than the ones the prompt gave would be asked for again.
    expect(
      report.reviews.map((r) => [r.case, r.turns, r.criteria.map((a) => a.id)]),
    ).toEqual([
      ["note-path", 1, ["request"]],
      ["csv-export", 1, ["AC1", "AC2", "AC3", "AC4"]],
    ]);
    const [without, withCriteria] = agent.calls.map((call) => call.prompt);
    expect(withCriteria).toContain("Given with the task's request:");
    expect(withCriteria).toContain(
      "- `AC4` Given no rows, when toCsv is called, then the text is the line with the column names only.",
    );
    expect(withCriteria).toContain("> Add toCsv(rows, columns)");
    expect(without).toContain("The request itself is the one criterion");
    expect(without).not.toContain("`AC1`");
  });
});
