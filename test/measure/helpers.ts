import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import type {
  EffectiveFactory,
  JsonObject,
  TurnRequest,
} from "../../src/model/types.js";
import type { FakeReply } from "../../src/exec/fake-agent.js";

export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const BENCH_FACTORY = join(REPO_ROOT, "examples", "bench", "factory");
export const MAKE_REPO = join(REPO_ROOT, "examples", "bench", "make-repo.mjs");
export const FIXTURE_KEY = "example/ofs-bench-fixture";

/** Runs the fixture script into a fresh temp directory; returns the directory and `label -> sha`. */
export function makeFixtureRepo(): {
  dir: string;
  shas: Record<string, string>;
  cleanup: () => void;
} {
  const holder = realpathSync(mkdtempSync(join(tmpdir(), "ofs-bench-repo-")));
  const dir = join(holder, "fixture");
  const out = execFileSync(process.execPath, [MAKE_REPO, dir], {
    encoding: "utf8",
  });
  const shas: Record<string, string> = {};
  for (const line of out.trim().split("\n")) {
    const [sha, label] = line.split(" ");
    if (sha && label) shas[label] = sha;
  }
  return {
    dir,
    shas,
    cleanup: () => rmSync(holder, { recursive: true, force: true }),
  };
}

/** One fixture repository for a whole test file. */
export function useFixtureRepo(): {
  readonly dir: string;
  readonly shas: Record<string, string>;
} {
  const state = {
    dir: "",
    shas: {} as Record<string, string>,
    cleanup: () => {},
  };
  beforeAll(() => {
    Object.assign(state, makeFixtureRepo());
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

export const FIXES: Record<string, Record<string, string>> = {
  "fix-median": {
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
  "add-word-count": {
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
  "extract-discount": {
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
};

/** The fixture task a stage turn is about, from the folder its request names. */
export function taskOf(turn: TurnRequest): string | undefined {
  return Object.keys(FIXES).find((slug) =>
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
  const files = fix && slug ? FIXES[slug] : undefined;
  if (files) reply.files = files;
  return reply;
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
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
