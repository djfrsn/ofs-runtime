import { execFileSync } from "node:child_process";
import {
  cpSync,
  writeFileSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, inject } from "vitest";
import { buildOnce } from "../helpers/build-once.js";
import { z } from "zod";
import { validateFactory } from "../../src/load/index.js";
import type {
  EffectiveFactory,
  JsonObject,
  TurnRequest,
} from "../../src/model/types.js";
import type { FakeReply } from "../../src/exec/fake-agent.js";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const BENCH_FACTORY = join(REPO_ROOT, "examples", "bench", "factory");
const MAKE_REPO = join(REPO_ROOT, "examples", "bench", "make-repo.mjs");
export const FIXTURE_KEY = "example/ofs-bench-fixture";

/** A fixture repository: its directory and `label -> sha`. */
interface FixtureRepo {
  dir: string;
  shas: Record<string, string>;
}

/** A fixture repository in a temp directory that `cleanup` removes. */
interface MadeFixtureRepo extends FixtureRepo {
  cleanup: () => void;
}

/** Copy the shared history, or run the fixture script directly outside the test runner. */
export function makeFixtureRepo(source?: string): MadeFixtureRepo {
  const holder = realpathSync.native(
    mkdtempSync(join(tmpdir(), "ofs-bench-repo-")),
  );
  const dir = join(holder, "fixture");
  try {
    const out = source
      ? readFileSync(join(source, "commits"), "utf8")
      : buildRepo(dir);
    if (source) cpSync(join(source, "repo"), dir, { recursive: true });
    return {
      dir,
      shas: parseCommits(out),
      cleanup: () => rmSync(holder, { recursive: true, force: true }),
    };
  } catch (error) {
    rmSync(holder, { recursive: true, force: true });
    throw error;
  }
}

function buildRepo(dir: string): string {
  return execFileSync(process.execPath, [MAKE_REPO, dir], {
    encoding: "utf8",
  });
}

function parseCommits(out: string): FixtureRepo["shas"] {
  const shas: Record<string, string> = {};
  for (const line of out.trim().split("\n")) {
    const [sha, label] = line.split(" ");
    if (sha && label) shas[label] = sha;
  }
  return shas;
}

/** Each suite owns its checkout, even when workers share the pinned history. */
export function useFixtureRepo(): Readonly<FixtureRepo> {
  const state: MadeFixtureRepo = {
    dir: "",
    shas: {},
    cleanup: () => {},
  };
  beforeAll(async () => {
    const root = inject("testBuildRoot");
    const source = root && join(root, "bench");
    if (source) {
      await buildOnce(source, () => {
        const out = buildRepo(join(source, "repo"));
        writeFileSync(join(source, "commits"), out);
      });
    }
    Object.assign(state, makeFixtureRepo(source));
  });
  afterAll(() => state.cleanup());
  return state;
}

export async function loadBenchFactory(): Promise<EffectiveFactory> {
  const { effective, diagnostics } = await validateFactory(BENCH_FACTORY);
  if (!effective)
    throw new Error(`bench factory is invalid: ${JSON.stringify(diagnostics)}`);
  return effective;
}

/** Worktrees registered in a checkout (the main one included). */
export function worktrees(checkout: string): string[] {
  return execFileSync("git", ["worktree", "list", "--porcelain"], {
    cwd: checkout,
    encoding: "utf8",
  })
    .split("\n")
    .filter((l) => l.startsWith("worktree "));
}

// ---------------------------------------------------------------------------
// What a "good" agent writes for each fixture task
// ---------------------------------------------------------------------------

const FIXES = new Map<string, Record<string, string>>([
  [
    "fix-median",
    {
      "tasks/fix-median/median.mjs": [
        "export function median(values) {",
        "  if (values.length === 0) throw new RangeError('median of an empty list');",
        "  const sorted = [...values].sort((a, b) => a - b);",
        "  const middle = Math.floor(sorted.length / 2);",
        "  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;",
        "}",
        "",
      ].join("\n"),
    },
  ],
  [
    "add-word-count",
    {
      "tasks/add-word-count/text.mjs": [
        "export function capitalize(text) {",
        "  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);",
        "}",
        "",
        "export function countWords(text) {",
        "  const trimmed = text.trim();",
        '  return trimmed === "" ? 0 : trimmed.split(/\\s+/).length;',
        "}",
        "",
      ].join("\n"),
    },
  ],
  [
    "extract-discount",
    {
      "tasks/extract-discount/cart.mjs": [
        "export function applyDiscount(amount, percentOff) {",
        "  return Math.max(0, amount - Math.round((amount * percentOff) / 100));",
        "}",
        "",
        "export function bookTotal(prices, percentOff) {",
        "  return applyDiscount(prices.reduce((a, b) => a + b, 0), percentOff);",
        "}",
        "",
        "export function toolTotal(prices, percentOff) {",
        "  return applyDiscount(prices.reduce((a, b) => a + b, 0), percentOff);",
        "}",
        "",
      ].join("\n"),
    },
  ],
]);

/** The fixture task a stage turn is about, from the folder its request names. */
function taskOf(turn: TurnRequest): string | undefined {
  return [...FIXES.keys()].find((slug) =>
    turn.prompt.includes(`tasks/${slug}/`),
  );
}

/**
 * `taskOf` for a whole conversation: a re-ask carries the retry text, not the task folder, so the
 * task of the conversation's first turn answers for every later turn of it.
 */
export function taskMemory(): (turn: TurnRequest) => string | undefined {
  const seen = new Map<string, string>();
  return (turn) => {
    const slug = taskOf(turn);
    if (slug !== undefined) seen.set(turn.sessionKey, slug);
    return seen.get(turn.sessionKey);
  };
}

/** A stage reply that claims success, with or without fixing the code. */
export function claim(turn: TurnRequest, fix: boolean): FakeReply {
  const slug = taskOf(turn);
  const reply: FakeReply = {
    text: "All tests pass now.",
    result: {
      status: "done",
      outputs: {
        summary: fix ? `fixed ${slug ?? "?"}` : "done, everything passes",
      },
    },
    usage: { inputTokens: 1000, outputTokens: 200, costUsd: 0.01 },
  };
  const files = fix && slug ? FIXES.get(slug) : undefined;
  if (files) reply.files = files;
  return reply;
}

/** The parts of a benchmark report's JSON that tests read; each summary row keeps every field as written. */
const ReportJson = z.object({
  runId: z.string(),
  summary: z.array(
    z.looseObject({
      configuration: z.string(),
      ran: z.number(),
      pass: z.number(),
      fail: z.number(),
      error: z.number(),
      notRun: z.number(),
      codePassRate: z.number().nullable(),
      notRunReason: z.string().optional(),
    }),
  ),
});

/** A benchmark report printed or written as JSON. */
export function parseReportJson(text: string): z.infer<typeof ReportJson> {
  return ReportJson.parse(JSON.parse(text));
}

/** The summary rows of a written `report.json`. */
export function readReportSummary(
  file: string,
): z.infer<typeof ReportJson>["summary"] {
  return parseReportJson(readFileSync(file, "utf8")).summary;
}

/** The value, or a failed test when it is missing. */
export function defined<T>(value: T | undefined, what = "value"): T {
  if (value === undefined) throw new Error(`expected a ${what}`);
  return value;
}

/** Adds a suite to the factory's loaded tree (benchmarks are read from there). */
export function addSuite(
  factory: EffectiveFactory,
  slug: string,
  suite: JsonObject,
  tasks: Record<string, JsonObject>,
): void {
  factory.loaded.benchmarks[slug] = {
    slug,
    suite: {
      file: `benchmarks/${slug}/suite.yaml`,
      data: { ...suite, tasks: Object.keys(tasks) },
    },
    tasks: Object.fromEntries(
      Object.entries(tasks).map(([t, data]) => [
        t,
        { file: `benchmarks/${slug}/tasks/${t}.yaml`, data },
      ]),
    ),
  };
}
