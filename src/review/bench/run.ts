/**
 * `ofs bench reviewers`: every reviewer configuration reviews every case, each in a new session
 * and a clean detached worktree at the change, with the same prompt a review stage builds
 * (criteria = the case's request, the diff, no evidence). Results are scored in code.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv } from "ajv";
import { stageProtocol } from "../../exec/prompts.js";
import { parseStageReply } from "../../exec/protocol.js";
import type {
  AgentDriver,
  EffectiveHarness,
  EffectiveWorker,
  TurnResult,
} from "../../model/types.js";
import { git } from "../../registry/git.js";
import { gitDiff, renderDiff } from "../diff.js";
import type { ReviewContext } from "../evidence.js";
import {
  REVIEW_RESULT_SCHEMA,
  REVIEWER_SYSTEM_PROMPT,
  reviewPrompt,
  type ReviewResult,
} from "../prompt.js";
import { DEFAULT_MAX_DIFF_BYTES } from "../settings.js";
import { scoreReview, type ReviewOutcome } from "./score.js";
import type { BenchCase, ReviewerConfig, ReviewerSuite } from "./suite.js";

interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
}

export interface ReviewRecord {
  config: string;
  adapter: string;
  model: string;
  case: string;
  planted: boolean;
  outcome: ReviewOutcome;
  verdict: ReviewResult["verdict"] | null;
  findings: ReviewResult["findings"];
  /** Why there is no valid result (outcome `error`). */
  error?: string;
  turns: number;
  durationMs: number;
  usage: Usage;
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
}

export interface ReviewerBenchReport {
  startedAt: string;
  tolerance: number;
  cases: Array<{ id: string; planted: boolean }>;
  configs: ConfigSummary[];
  reviews: ReviewRecord[];
}

export interface ReviewerBenchInput {
  suite: ReviewerSuite;
  /** The fixture repository (see `buildSuiteRepo`). */
  repoDir: string;
  configs: ReviewerConfig[];
  cases: BenchCase[];
  /** One driver per configuration; closed by the benchmark. */
  driverFor: (config: ReviewerConfig) => AgentDriver;
  maxDiffBytes?: number;
  onReview?: (record: ReviewRecord) => void;
  now?: () => Date;
}

const ajv = new Ajv({ allErrors: true, strict: false });
const validateResult = ajv.compile<ReviewResult>(REVIEW_RESULT_SCHEMA);
const PROTOCOL = stageProtocol({ name: "review" }, REVIEW_RESULT_SCHEMA, []);

function addCount(a: number | null, b: number | undefined): number | null {
  return b === undefined ? a : (a ?? 0) + b;
}

function addUsage(total: Usage, turn: TurnResult["usage"]): Usage {
  return {
    inputTokens: addCount(total.inputTokens, turn?.inputTokens),
    outputTokens: addCount(total.outputTokens, turn?.outputTokens),
    costUsd: addCount(total.costUsd, turn?.costUsd),
  };
}

/** Adds a review's totals; a count the review does not know (null) leaves the total as it is. */
function addUsageTotals(total: Usage, more: Usage): Usage {
  return {
    inputTokens: addCount(total.inputTokens, more.inputTokens ?? undefined),
    outputTokens: addCount(total.outputTokens, more.outputTokens ?? undefined),
    costUsd: addCount(total.costUsd, more.costUsd ?? undefined),
  };
}

const NO_USAGE: Usage = {
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
};

/** The prompt a review stage would build for this case: no proof plan, no evidence. */
export async function casePrompt(
  repoDir: string,
  benchCase: BenchCase,
  maxDiffBytes = DEFAULT_MAX_DIFF_BYTES,
): Promise<string> {
  const diff = await gitDiff(repoDir, benchCase.before, benchCase.after);
  const context: ReviewContext = {
    criteriaSource: "request",
    criteria: [{ text: benchCase.request }],
    proof: [],
    checks: [],
  };
  const rendered = renderDiff(
    {
      available: true,
      repos: [
        {
          repository: null,
          base: benchCase.before,
          head: benchCase.after,
          ...diff,
        },
      ],
    },
    maxDiffBytes,
  );
  return reviewPrompt({
    title: `case \`${benchCase.id}\``,
    context,
    diff: rendered,
    protocol: PROTOCOL,
  });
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

/** Parses and checks a review reply; the error says what to fix. */
export function readReviewReply(
  text: string,
): { ok: true; value: ReviewResult } | { ok: false; error: string } {
  const reply = parseStageReply(text);
  if (!reply.ok) return reply;
  if (reply.value.status !== "done")
    return {
      ok: false,
      error: 'a review cannot ask for a gate; reply with status "done"',
    };
  if (!validateResult(reply.value.outputs))
    return {
      ok: false,
      error: `outputs do not match the output schema: ${ajv.errorsText(validateResult.errors, { dataVar: "outputs" })}`,
    };
  return { ok: true, value: reply.value.outputs };
}

/** A case of the run with the review prompt built for it. */
interface PromptedCase {
  benchCase: BenchCase;
  prompt: string;
}

async function reviewOne(
  input: ReviewerBenchInput,
  driver: AgentDriver,
  config: ReviewerConfig,
  { benchCase, prompt }: PromptedCase,
  runId: string,
): Promise<ReviewRecord> {
  const workDir = mkdtempSync(join(tmpdir(), "ofs-review-bench-"));
  const cwd = join(workDir, "repo");
  const started = Date.now();
  let usage = NO_USAGE;
  let turns = 0;
  let result: ReviewResult | undefined;
  let error: string | undefined;
  try {
    const add = await git(input.repoDir, [
      "worktree",
      "add",
      "--detach",
      cwd,
      benchCase.after,
    ]);
    if (add.code !== 0)
      throw new Error(`git worktree add failed: ${add.stderr.trim()}`);
    const sessionKey = `bench-reviewers:${runId}:${config.name}:${benchCase.id}`;
    let next = prompt;
    // The first answer, and one more when it is not a valid review result.
    for (let attempt = 1; attempt <= 2 && result === undefined; attempt += 1) {
      const turn = await driver.runTurn({
        taskId: `bench-reviewers-${runId}`,
        kind: "stage",
        review: true,
        worker: reviewerWorker(config),
        sessionKey,
        cwd,
        prompt: next,
        meta: { stage: "review", attempt },
      });
      turns += 1;
      usage = addUsage(usage, turn.usage);
      const parsed = readReviewReply(turn.text);
      if (parsed.ok) result = parsed.value;
      else {
        error = parsed.error;
        next = `Your result was not accepted: ${parsed.error}\nReply again, ending with the ofs-result block.\n\n${PROTOCOL}`;
      }
    }
  } catch (e) {
    error = (e as Error).message;
  } finally {
    await git(input.repoDir, ["worktree", "remove", "--force", cwd]);
    rmSync(workDir, { recursive: true, force: true });
  }
  const scored = {
    config: config.name,
    adapter: config.adapter,
    model: config.model,
    case: benchCase.id,
    planted: benchCase.bug !== undefined,
    outcome: scoreReview(benchCase, result, input.suite.tolerance),
    verdict: result?.verdict ?? null,
    findings: result?.findings ?? [],
  };
  const spent = { turns, durationMs: Date.now() - started, usage };
  // `error` sits between the result and the cost, as the report has always printed it.
  return result === undefined && error !== undefined
    ? { ...scored, error, ...spent }
    : { ...scored, ...spent };
}

function summarize(
  config: ReviewerConfig,
  reviews: ReviewRecord[],
): ConfigSummary {
  let usage = NO_USAGE;
  for (const r of reviews) usage = addUsageTotals(usage, r.usage);
  const planted = reviews.filter((r) => r.planted);
  const clean = reviews.filter((r) => !r.planted);
  return {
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
}

export async function runReviewerBench(
  input: ReviewerBenchInput,
): Promise<ReviewerBenchReport> {
  const startedAt = (input.now ?? (() => new Date()))();
  const runId = startedAt.getTime().toString(36);
  const prompted: PromptedCase[] = [];
  for (const c of input.cases)
    prompted.push({
      benchCase: c,
      prompt: await casePrompt(input.repoDir, c, input.maxDiffBytes),
    });
  const reviews: ReviewRecord[] = [];
  const configs: ConfigSummary[] = [];
  for (const config of input.configs) {
    const driver = input.driverFor(config);
    const mine: ReviewRecord[] = [];
    try {
      for (const item of prompted) {
        const record = await reviewOne(input, driver, config, item, runId);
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
    cases: input.cases.map((c) => ({ id: c.id, planted: c.bug !== undefined })),
    configs,
    reviews,
  };
}

const num = (n: number | null, digits = 0) =>
  n === null ? "n/a" : digits > 0 ? n.toFixed(digits) : String(n);

export function renderReviewerMarkdown(report: ReviewerBenchReport): string {
  const lines = [
    "# Reviewer catch rate",
    "",
    `Run started ${report.startedAt}. A catch: verdict changes_requested and a finding at the planted file, within ${report.tolerance} lines of the planted range. On a clean case anything but approved is a false alarm.`,
    "",
    "| config | adapter / model | caught / planted | false alarms / clean | errors | time (s) | input tokens | output tokens | cost (USD) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.configs.map(
      (c) =>
        `| ${c.config} | ${c.adapter} / ${c.model} | ${c.caught} / ${c.planted} | ${c.falseAlarms} / ${c.clean} | ${c.errors} | ${(c.durationMs / 1000).toFixed(1)} | ${num(c.usage.inputTokens)} | ${num(c.usage.outputTokens)} | ${num(c.usage.costUsd, 4)} |`,
    ),
    "",
    "## Per case",
    "",
    `| case | ${report.configs.map((c) => c.config).join(" | ")} |`,
    `| --- |${report.configs.map(() => " --- |").join("")}`,
    ...report.cases.map((c) => {
      const cells = report.configs.map(
        (cfg) =>
          report.reviews.find((r) => r.config === cfg.config && r.case === c.id)
            ?.outcome ?? "-",
      );
      return `| ${c.id}${c.planted ? "" : " (clean)"} | ${cells.join(" | ")} |`;
    }),
    "",
  ];
  return lines.join("\n");
}
