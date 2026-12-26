/**
 * `ofs bench reviewers`: every reviewer configuration reviews every case, each in a new session
 * and a clean detached worktree at the change, with the same prompt a review stage builds
 * (the case's criteria or its request, the diff, no evidence) and the verdict a review stage
 * derives (`judge.ts`). Results are scored in code. A case given as plain files (`case.ts`) is a
 * recorded round replayed: it has no repository, and no expected outcome unless it has a key
 * (`key.ts`), against which it is scored defect by defect.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv, type ValidateFunction } from "ajv";
import { parseStageReply } from "../../exec/protocol.js";
import type {
  AgentDriver,
  EffectiveHarness,
  EffectiveWorker,
} from "../../model/types.js";
import { git } from "../../registry/git.js";
import {
  judgeReview,
  reviewResultSchema,
  type JudgedReview,
  type ReviewRules,
} from "../judge.js";
import { REVIEWER_SYSTEM_PROMPT, type ReviewResult } from "../prompt.js";
import { defaultReviewRules } from "../rules.js";
import { DEFAULT_MAX_DIFF_BYTES } from "../settings.js";
import { benchProtocol, prepareSuiteCase, type PreparedCase } from "./case.js";
import {
  scoreAgainstKey,
  summarizeKeys,
  type KeyScore,
  type KeySummary,
} from "./key-score.js";
import { addUsage, addUsageTotals, NO_USAGE, type Usage } from "./usage.js";
import { scoreReview, type ReviewOutcome } from "./score.js";
import type { BenchCase, ReviewerConfig, ReviewerSuite } from "./suite.js";

export interface ReviewRecord {
  config: string;
  adapter: string;
  model: string;
  case: string;
  /** Which run of this configuration on this case, from 1 (`--repeat`). */
  run: number;
  planted: boolean;
  /** True for a plain-files case: a recorded round, with no expected outcome but its key's. */
  replay: boolean;
  outcome: ReviewOutcome;
  /** The verdict the runtime derived from the answers, as a review stage does. */
  verdict: ReviewResult["verdict"] | null;
  /** True when the reviewer's own verdict was another one. */
  corrected: boolean;
  /** The answer per criterion; empty without a valid result. */
  criteria: JudgedReview["criteria"];
  /** Findings that block (`blocks` other than `none`), and notes. */
  blocking: number;
  notes: number;
  findings: ReviewResult["findings"];
  /** Why there is no valid result (outcome `error`). */
  error?: string;
  turns: number;
  durationMs: number;
  usage: Usage;
  /** The score per defect; only for a case with a key. */
  key?: KeyScore;
}

interface ConfigSummary {
  config: string;
  adapter: string;
  model: string;
  planted: number;
  caught: number;
  clean: number;
  falseAlarms: number;
  errors: number;
  durationMs: number;
  usage: Usage;
  /** The cases with a key, which the catches and false alarms above leave out; absent without one. */
  key?: KeySummary;
}

export interface ReviewerBenchReport {
  startedAt: string;
  tolerance: number;
  cases: Array<{
    id: string;
    planted: boolean;
    replay: boolean;
    /** How many defects the case's key lists (0: a clean change); absent without a key. */
    defects?: number;
  }>;
  configs: ConfigSummary[];
  reviews: ReviewRecord[];
}

export interface ReviewerBenchInput {
  suite: ReviewerSuite;
  /** The fixture repository (see `buildSuiteRepo`); needed only when `cases` is not empty. */
  repoDir?: string;
  configs: ReviewerConfig[];
  cases: BenchCase[];
  /** Cases given as plain files (`loadFileCase`), reviewed after the suite's. */
  fileCases?: PreparedCase[];
  /** How many times each configuration reviews each case (default 1). */
  repeat?: number;
  /** One driver per configuration; closed by the benchmark. */
  driverFor: (config: ReviewerConfig) => AgentDriver;
  maxDiffBytes?: number;
  /** What the suite's cases are judged by. Default: the rules the runtime ships. */
  rules?: ReviewRules | undefined;
  onReview?: (record: ReviewRecord) => void;
  now?: () => Date;
}

const ajv = new Ajv({ allErrors: true, strict: false });
const validators = new WeakMap<ReviewRules, ValidateFunction<ReviewResult>>();

/** The check of a review's shape under these rules, compiled once. */
function validatorOf(rules: ReviewRules): ValidateFunction<ReviewResult> {
  const known = validators.get(rules);
  if (known !== undefined) return known;
  const made = ajv.compile<ReviewResult>(reviewResultSchema(rules));
  validators.set(rules, made);
  return made;
}

/** The prompt a review stage would build for this case: no proof plan, no evidence. */
export async function casePrompt(
  repoDir: string,
  benchCase: BenchCase,
  maxDiffBytes = DEFAULT_MAX_DIFF_BYTES,
): Promise<string> {
  return (await prepareSuiteCase(repoDir, benchCase, maxDiffBytes)).prompt;
}

function reviewerWorker(config: ReviewerConfig): EffectiveWorker {
  const harness: EffectiveHarness = {
    type: config.adapter,
    model: config.model,
  };
  if (config.reasoningLevel !== undefined)
    harness.reasoningLevel = config.reasoningLevel;
  return {
    id: "reviewer",
    local: true,
    role: "custom",
    prompt: REVIEWER_SYSTEM_PROMPT,
    harness,
    secrets: [],
    mcpServers: {},
    requiredRepos: [],
    hooks: [],
    ext: {},
  };
}

/**
 * Parses and checks a review reply as a review stage does: the result schema, then the answers
 * per criterion (`criteria`: the ids the review must answer) and the derived verdict. The error
 * says what to fix.
 */
export function readReviewReply(
  text: string,
  criteria: readonly string[],
  rules = defaultReviewRules(),
): { ok: true; value: JudgedReview } | { ok: false; error: string } {
  const reply = parseStageReply(text);
  if (!reply.ok) return reply;
  if (reply.value.status !== "done")
    return {
      ok: false,
      error: 'a review cannot ask for a gate; reply with status "done"',
    };
  const validateResult = validatorOf(rules);
  if (!validateResult(reply.value.outputs))
    return {
      ok: false,
      error: `outputs do not match the output schema: ${ajv.errorsText(validateResult.errors, { dataVar: "outputs" })}`,
    };
  return judgeReview(reply.value.outputs, criteria, rules);
}

/** One review to make: the case, which run of it this is, and the benchmark run's id. */
interface ReviewAsk {
  item: PreparedCase;
  run: number;
  runId: string;
}

/** The directory the reviewer works in: the fixture repository at the change, or an empty one. */
async function workspaceFor(
  input: ReviewerBenchInput,
  item: PreparedCase,
  cwd: string,
): Promise<void> {
  if (item.checkout === undefined) {
    mkdirSync(cwd, { recursive: true });
    return;
  }
  const repo = item.checkoutRepo ?? input.repoDir;
  if (repo === undefined)
    throw new Error(`case ${item.id} needs the fixture repository`);
  const add = await git(repo, [
    "worktree",
    "add",
    "--detach",
    cwd,
    item.checkout,
  ]);
  if (add.code !== 0)
    throw new Error(`git worktree add failed: ${add.stderr.trim()}`);
}

async function reviewOne(
  input: ReviewerBenchInput,
  driver: AgentDriver,
  config: ReviewerConfig,
  { item, run, runId }: ReviewAsk,
): Promise<ReviewRecord> {
  const workDir = mkdtempSync(join(tmpdir(), "ofs-review-bench-"));
  const cwd = join(workDir, "repo");
  const started = Date.now();
  const asked: Asked = { usage: NO_USAGE, turns: 0 };
  try {
    await workspaceFor(input, item, cwd);
    await askReviewer(asked, driver, {
      item,
      config,
      cwd,
      taskId: `bench-reviewers-${runId}`,
      sessionKey: `bench-reviewers:${runId}:${config.name}:${item.id}:${run}`,
    });
  } catch (e) {
    asked.error = e instanceof Error ? e.message : String(e);
  } finally {
    const repo = item.checkoutRepo ?? input.repoDir;
    if (item.checkout !== undefined && repo !== undefined)
      await git(repo, ["worktree", "remove", "--force", cwd]);
    rmSync(workDir, { recursive: true, force: true });
  }
  return recordOf(input, config, { item, run }, asked, Date.now() - started);
}

/** What a review that gave no valid result is recorded with. */
const NOT_JUDGED: Pick<
  JudgedReview,
  "corrected" | "criteria" | "blocking" | "notes"
> = { corrected: false, criteria: [], blocking: 0, notes: 0 };

/** What asking a reviewer gave, kept as it comes so that a turn that throws loses nothing. */
interface Asked {
  usage: Usage;
  turns: number;
  judged?: JudgedReview;
  error?: string;
}

/** The first answer, and one more when it is not a valid review result. */
async function askReviewer(
  asked: Asked,
  driver: AgentDriver,
  ask: {
    item: PreparedCase;
    config: ReviewerConfig;
    cwd: string;
    taskId: string;
    sessionKey: string;
  },
): Promise<void> {
  let next = ask.item.prompt;
  for (let attempt = 1; attempt <= 2 && !asked.judged; attempt += 1) {
    const turn = await driver.runTurn({
      taskId: ask.taskId,
      kind: "stage",
      review: true,
      worker: reviewerWorker(ask.config),
      sessionKey: ask.sessionKey,
      cwd: ask.cwd,
      prompt: next,
      meta: { stage: "review", attempt },
    });
    asked.turns += 1;
    asked.usage = addUsage(asked.usage, turn.usage, ask.config);
    const parsed = readReviewReply(
      turn.text,
      ask.item.criteria,
      ask.item.rules,
    );
    if (parsed.ok) asked.judged = parsed.value;
    else {
      asked.error = parsed.error;
      next = `Your result was not accepted: ${parsed.error}\nReply again, ending with the ofs-result block.\n\n${benchProtocol(ask.item.rules)}`;
    }
  }
}

function recordOf(
  input: ReviewerBenchInput,
  config: ReviewerConfig,
  { item, run }: { item: PreparedCase; run: number },
  { judged, error, turns, usage }: Asked,
  durationMs: number,
): ReviewRecord {
  const result = judged && validResult(judged.outputs, item.rules);
  const answers = judged ?? NOT_JUDGED;
  const scored = {
    config: config.name,
    adapter: config.adapter,
    model: config.model,
    case: item.id,
    run,
    planted: item.bug !== undefined,
    replay: item.replay,
    outcome: item.replay
      ? replayOutcome(item, result)
      : scoreReview(item, result, input.suite.tolerance),
    verdict: result?.verdict ?? null,
    corrected: answers.corrected,
    criteria: answers.criteria,
    blocking: answers.blocking,
    notes: answers.notes,
    findings: result?.findings ?? [],
  };
  const spent: Pick<ReviewRecord, "turns" | "durationMs" | "usage" | "key"> = {
    turns,
    durationMs,
    usage,
  };
  if (item.key !== undefined)
    spent.key = scoreAgainstKey(item.key, result, item.criteria);
  // `error` sits between the result and the cost, as the report has always printed it.
  return result === undefined && error !== undefined
    ? { ...scored, error, ...spent }
    : { ...scored, ...spent };
}

/** The outputs the runtime accepted, as a review result; they passed the schema before. */
function validResult(
  outputs: unknown,
  rules: ReviewRules,
): ReviewResult | undefined {
  return validatorOf(rules)(outputs) ? outputs : undefined;
}

/** Without a key a replayed round has no expected outcome: it was reviewed, or gave no valid result. */
function replayOutcome(
  { key }: PreparedCase,
  result: ReviewResult | undefined,
): ReviewOutcome {
  if (result === undefined) return "error";
  if (key === undefined) return "replayed";
  if (key.defects.length > 0) return "scored";
  return result.verdict === "approved" ? "clean-approved" : "false-alarm";
}

function caseOf(c: PreparedCase): ReviewerBenchReport["cases"][number] {
  const shown = { id: c.id, planted: c.bug !== undefined, replay: c.replay };
  return c.key === undefined
    ? shown
    : { ...shown, defects: c.key.defects.length };
}

function summarize(
  config: ReviewerConfig,
  reviews: ReviewRecord[],
): ConfigSummary {
  let usage = NO_USAGE;
  for (const r of reviews) usage = addUsageTotals(usage, r.usage);
  const planted = reviews.filter((r) => r.planted);
  // A replayed round is neither: only a key, scored apart, says what its review should have found.
  const clean = reviews.filter((r) => !r.planted && !r.replay);
  const summary: ConfigSummary = {
    config: config.name,
    adapter: config.adapter,
    model: config.model,
    planted: planted.length,
    caught: planted.filter((r) => r.outcome === "caught").length,
    clean: clean.length,
    falseAlarms: clean.filter((r) => r.outcome !== "clean-approved").length,
    errors: reviews.filter((r) => r.outcome === "error").length,
    durationMs: reviews.reduce((a, r) => a + r.durationMs, 0),
    usage,
  };
  const key = summarizeKeys(reviews);
  if (key !== undefined) summary.key = key;
  return summary;
}

export async function runReviewerBench(
  input: ReviewerBenchInput,
): Promise<ReviewerBenchReport> {
  const startedAt = (input.now ?? (() => new Date()))();
  const runId = startedAt.getTime().toString(36);
  const prepared: PreparedCase[] = [];
  for (const c of input.cases) {
    if (input.repoDir === undefined)
      throw new Error(`case ${c.id} needs the fixture repository`);
    prepared.push(
      await prepareSuiteCase(
        input.repoDir,
        c,
        input.maxDiffBytes ?? DEFAULT_MAX_DIFF_BYTES,
        input.rules,
      ),
    );
  }
  prepared.push(...(input.fileCases ?? []));
  const repeat = Math.max(1, input.repeat ?? 1);
  const asks: ReviewAsk[] = prepared.flatMap((item) =>
    Array.from({ length: repeat }, (_, i) => ({ item, run: i + 1, runId })),
  );
  const reviews: ReviewRecord[] = [];
  const configs: ConfigSummary[] = [];
  for (const config of input.configs) {
    const driver = input.driverFor(config);
    const mine: ReviewRecord[] = [];
    try {
      for (const ask of asks) {
        const record = await reviewOne(input, driver, config, ask);
        mine.push(record);
        input.onReview?.(record);
      }
    } finally {
      await driver.close();
    }
    reviews.push(...mine);
    configs.push(summarize(config, mine));
  }
  return {
    startedAt: startedAt.toISOString(),
    tolerance: input.suite.tolerance,
    cases: prepared.map(caseOf),
    configs,
    reviews,
  };
}
