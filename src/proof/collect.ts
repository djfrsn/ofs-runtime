/**
 * Evidence collection: the runtime proves every criterion of the approved plan itself, in clean
 * checkouts of the final commit (and of the base commit where a proof needs it), and keeps the
 * output and files as blobs. The agent's working tree is never used, and nothing the agent
 * reported counts.
 */
import { existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import { runCommand } from "../exec/commands.js";
import { AGENT_SESSION_MARKER, DEFAULT_BILLING_KEYS } from "../harness/env.js";
import type { Store } from "../exec/store.js";
import { mediaType, storeFile } from "./blobs.js";
import {
  changedFiles,
  CheckoutError,
  overlay,
  resetCheckout,
  restoreFile,
  withCheckout,
  type ChangedFile,
} from "./checkout.js";
import { proofRepository } from "./plan.js";
import type { FactoryProofSettings } from "./settings.js";
import type {
  EvidenceFile,
  MetricResult,
  MutationResult,
  PlanCriterion,
  Proof,
  ProofEvidenceCollectedPayload,
  ProofPlan,
  ProofRun,
  ProofTamperFlaggedPayload,
  Viewport,
} from "./types.js";

const DEFAULT_PROOF_TIMEOUT_SECONDS = 600;
/** At most this many changed source files are reverted by the mutation check. */
const MUTATION_LIMIT = 20;

const SETUP_FAILED = Symbol("setup failed");
const SETUP_REASON = (where: string): string =>
  `the setup command (x-ofs.proof.setup) failed in the clean checkout of the ${where} commit`;

/** One git worktree of the task: where the agent worked, and the commit the task started from. */
export interface TaskRepo {
  repository: string;
  dir: string;
  baseCommit: string;
  headCommit: string;
}

export interface CollectInput {
  store: Store;
  taskId: string;
  stage: string;
  visit: number;
  attempt: number;
  planDigest: string;
  plan: ProofPlan;
  repos: TaskRepo[];
  settings: FactoryProofSettings;
  /**
   * The machine's rule for the environment of a command the runtime runs: the fixed list and
   * `commands.env.pass` (`src/exec/command-env.ts`). Default: the fixed list of this process.
   */
  commands?: CommandEnvRule | undefined;
  /** What the runtime sets for every command of this task (the executor's `env`, `OFS_TASK_ID`, `OFS_STAGE`). */
  env: NodeJS.ProcessEnv;
}

export interface CollectResult {
  evidence: ProofEvidenceCollectedPayload[];
  tamper: ProofTamperFlaggedPayload[];
}

/** Proves each criterion of the plan, in order. */
export async function collectEvidence(
  input: CollectInput,
): Promise<CollectResult> {
  const scratch = join(input.store.paths.dir, "proof", input.taskId);
  const out: CollectResult = { evidence: [], tamper: [] };
  try {
    for (const [index, criterion] of input.plan.criteria.entries()) {
      const collector = new CriterionCollector(
        input,
        criterion,
        join(scratch, `c${index + 1}`),
      );
      out.evidence.push(await collector.collect());
      out.tamper.push(...collector.tamper);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return out;
}

class CriterionCollector {
  readonly tamper: ProofTamperFlaggedPayload[] = [];
  private readonly runs: ProofRun[] = [];
  private readonly files: EvidenceFile[] = [];
  private readonly input: CollectInput;
  private readonly criterion: PlanCriterion;
  private readonly scratch: string;

  constructor(input: CollectInput, criterion: PlanCriterion, scratch: string) {
    this.input = input;
    this.criterion = criterion;
    this.scratch = scratch;
  }

  async collect(): Promise<ProofEvidenceCollectedPayload> {
    const { criterion } = this;
    const proof = criterion.proof;
    const base = {
      visit: this.input.visit,
      attempt: this.input.attempt,
      planDigest: this.input.planDigest,
      criterion: criterion.id,
      text: criterion.text,
    };
    if (proof === null) {
      return {
        ...base,
        type: null,
        status: "unproven",
        reason: "the plan gives no proof method for this criterion",
        repository: null,
        baseCommit: null,
        headCommit: null,
        runs: [],
        files: [],
      };
    }
    if (proof.type === "human") {
      const payload: ProofEvidenceCollectedPayload = {
        ...base,
        type: "human",
        status: "needs_human",
        reason:
          "a person must check this criterion; the runtime never passes it",
        repository: null,
        baseCommit: null,
        headCommit: null,
        runs: [],
        files: [],
      };
      if (proof.instructions !== undefined)
        payload.instructions = proof.instructions;
      return payload;
    }
    const label = proofRepository(
      proof,
      this.input.repos.map((r) => r.repository),
    );
    const repo = this.input.repos.find((r) => r.repository === label);
    const result = (
      status: "passed" | "failed",
      reason: string,
      extra: Partial<ProofEvidenceCollectedPayload> = {},
    ): ProofEvidenceCollectedPayload => ({
      ...base,
      type: proof.type,
      status,
      reason,
      repository: repo?.repository ?? proof.repository ?? null,
      baseCommit: repo?.baseCommit ?? null,
      headCommit: repo?.headCommit ?? null,
      runs: this.runs,
      files: this.files,
      ...extra,
    });
    if (!repo)
      return result(
        "failed",
        `no git worktree of repository ${proof.repository ?? "(the only repository)"} in this task`,
      );
    try {
      const outcome = await this.prove(proof, repo);
      return result(
        outcome.passed ? "passed" : "failed",
        outcome.reason,
        outcome.extra,
      );
    } catch (error) {
      if (error instanceof CheckoutError)
        return result("failed", error.message);
      throw error;
    }
  }

  private async prove(
    proof: Exclude<Proof, { type: "human" }>,
    repo: TaskRepo,
  ): Promise<{
    passed: boolean;
    reason: string;
    extra?: Partial<ProofEvidenceCollectedPayload>;
  }> {
    switch (proof.type) {
      case "command":
        return this.command(proof, repo);
      case "test":
        return this.test(proof, repo);
      case "screenshot":
      case "video":
        return this.recording(proof, repo);
      case "metric":
        return this.metric(proof, repo);
      case "artifact":
        return this.artifact(proof, repo);
    }
  }

  // --- the proof types ---------------------------------------------------------

  private async command(
    proof: Extract<Proof, { type: "command" }>,
    repo: TaskRepo,
  ) {
    const head = await this.inCheckout(repo, repo.headCommit, "head", (dir) =>
      this.run("head", proof.run, dir, repo.headCommit, proof),
    );
    if (head === SETUP_FAILED)
      return { passed: false, reason: SETUP_REASON("head") };
    if (head.exitCode !== 0)
      return {
        passed: false,
        reason: `\`${proof.run}\` ${exitText(head)} on the head commit`,
      };
    return this.withMutation(proof, repo, "exits 0 on the head commit");
  }

  private async test(proof: Extract<Proof, { type: "test" }>, repo: TaskRepo) {
    await this.flagTampering(proof, repo);
    const onBase = await this.inCheckout(
      repo,
      repo.baseCommit,
      "base",
      async (dir) => {
        const missing = await overlay(dir, repo.headCommit, proof.files);
        if (missing.length > 0) return { missing, run: undefined };
        return {
          missing,
          run: await this.run("base", proof.run, dir, repo.baseCommit, proof),
        };
      },
    );
    if (onBase === SETUP_FAILED)
      return { passed: false, reason: SETUP_REASON("base") };
    if (onBase.run === undefined)
      return {
        passed: false,
        reason: `test file ${onBase.missing.join(", ")} is not in the head commit`,
      };
    const head = await this.inCheckout(repo, repo.headCommit, "head", (dir) =>
      this.run("head", proof.run, dir, repo.headCommit, proof),
    );
    if (head === SETUP_FAILED)
      return { passed: false, reason: SETUP_REASON("head") };
    if (onBase.run.exitCode === 0) {
      return {
        passed: false,
        reason:
          "the test passes on the base commit (with the new test files), so it does not show that the change works: a red/green test must fail without the implementation",
      };
    }
    if (head.exitCode !== 0)
      return {
        passed: false,
        reason: `the test fails on the head commit: \`${proof.run}\` ${exitText(head)}`,
      };
    return this.withMutation(
      proof,
      repo,
      `fails on the base commit (${exitText(onBase.run)}) and passes on the head commit`,
    );
  }

  private async recording(
    proof: Extract<Proof, { type: "screenshot" | "video" }>,
    repo: TaskRepo,
  ) {
    const viewports: Array<Viewport | undefined> = proof.viewports ?? [
      undefined,
    ];
    const outcome = await this.inCheckout(
      repo,
      repo.headCommit,
      "head",
      async (dir) => {
        for (const [i, viewport] of viewports.entries()) {
          const evidenceDir = join(this.scratch, `evidence-${i + 1}`);
          rmSync(evidenceDir, { recursive: true, force: true });
          mkdirSync(evidenceDir, { recursive: true });
          const env: NodeJS.ProcessEnv = { OFS_EVIDENCE_DIR: evidenceDir };
          if (viewport) {
            env["OFS_VIEWPORT_WIDTH"] = String(viewport.width);
            env["OFS_VIEWPORT_HEIGHT"] = String(viewport.height);
          }
          const label = viewport
            ? `viewport ${viewport.width}x${viewport.height}`
            : "head";
          const run = await this.run(
            label,
            proof.run,
            dir,
            repo.headCommit,
            proof,
            env,
          );
          if (run.exitCode !== 0)
            return `\`${proof.run}\` ${exitText(run)} at ${label}`;
          for (const file of proof.files) {
            const path = inside(evidenceDir, file);
            if (
              path === undefined ||
              !existsSync(path) ||
              !lstatSync(path).isFile()
            )
              return `${file} was not written at ${label}`;
            const stored = storeFile(this.input.store.paths.dir, path);
            const kept: EvidenceFile = {
              path: file,
              ...stored,
              mediaType: mediaType(file),
            };
            if (viewport) kept.viewport = viewport;
            this.files.push(kept);
          }
        }
        return undefined;
      },
    );
    if (outcome === SETUP_FAILED)
      return { passed: false, reason: SETUP_REASON("head") };
    if (outcome !== undefined) return { passed: false, reason: outcome };
    return {
      passed: true,
      reason: `exits 0 and writes ${proof.files.join(", ")}${proof.viewports ? ` at ${viewports.length} viewport${viewports.length === 1 ? "" : "s"}` : ""}`,
    };
  }

  private async metric(
    proof: Extract<Proof, { type: "metric" }>,
    repo: TaskRepo,
  ) {
    const metric: MetricResult = { direction: proof.direction, head: null };
    if (proof.bound !== undefined) metric.bound = proof.bound;
    if (proof.minChange !== undefined) metric.minChange = proof.minChange;
    const measure = async (
      which: "head" | "base",
    ): Promise<number | string> => {
      const commit = which === "head" ? repo.headCommit : repo.baseCommit;
      const run = await this.inCheckout(repo, commit, which, (dir) =>
        this.run(which, proof.run, dir, commit, proof),
      );
      if (run === SETUP_FAILED) return SETUP_REASON(which);
      if (run.exitCode !== 0)
        return `\`${proof.run}\` ${exitText(run)} on the ${which} commit`;
      const value = readMetric(run.text);
      return (
        value ??
        `\`${proof.run}\` printed no number on its last line on the ${which} commit`
      );
    };
    const head = await measure("head");
    if (typeof head === "string")
      return { passed: false, reason: head, extra: { metric } };
    metric.head = head;
    const problems: string[] = [];
    const outOfBound = boundProblem(proof, head);
    if (outOfBound !== undefined) problems.push(outOfBound);
    // The base value is always measured, for the record; it decides the verdict only with minChange.
    const base = await measure("base");
    metric.base = typeof base === "string" ? null : base;
    if (proof.minChange !== undefined) {
      if (typeof base === "string")
        return { passed: false, reason: base, extra: { metric } };
      const change = proof.direction === "lower" ? base - head : head - base;
      if (change < proof.minChange)
        problems.push(
          `it changed by ${round(change)} in the better direction against the base value ${base}; at least ${proof.minChange} is required`,
        );
    }
    if (problems.length > 0)
      return {
        passed: false,
        reason: `the metric ${problems.join(" and ")}`,
        extra: { metric },
      };
    return {
      passed: true,
      reason: `the metric is ${head}${metric.base !== undefined && metric.base !== null ? ` (base ${metric.base})` : ""}`,
      extra: { metric },
    };
  }

  private async artifact(
    proof: Extract<Proof, { type: "artifact" }>,
    repo: TaskRepo,
  ) {
    const outcome = await this.inCheckout(
      repo,
      repo.headCommit,
      "head",
      async (dir) => {
        const path = inside(dir, proof.path);
        if (path === undefined || !existsSync(path))
          return `${proof.path} is not in the head commit`;
        if (!lstatSync(path).isFile())
          return `${proof.path} is not a regular file`;
        const stored = storeFile(this.input.store.paths.dir, path);
        this.files.push({
          path: proof.path,
          ...stored,
          mediaType: mediaType(proof.path),
        });
        if (proof.digest !== undefined) {
          return stored.sha256 === proof.digest
            ? undefined
            : `${proof.path} has sha256 ${stored.sha256}, not ${proof.digest}`;
        }
        const run = await this.run(
          "artifact check",
          proof.run ?? "false",
          dir,
          repo.headCommit,
          proof,
          { OFS_ARTIFACT: path },
        );
        return run.exitCode === 0
          ? undefined
          : `\`${proof.run ?? ""}\` ${exitText(run)}`;
      },
    );
    if (outcome === SETUP_FAILED)
      return { passed: false, reason: SETUP_REASON("head") };
    if (outcome !== undefined) return { passed: false, reason: outcome };
    return {
      passed: true,
      reason:
        proof.digest !== undefined
          ? `${proof.path} has the declared sha256`
          : `${proof.path} passes its check`,
    };
  }

  // --- tampering and mutation ------------------------------------------------------

  /** Flags named test files that existed on the base commit and were modified or deleted by the task. */
  private async flagTampering(
    proof: Extract<Proof, { type: "test" }>,
    repo: TaskRepo,
  ): Promise<void> {
    for (const change of await changedFiles(
      repo.dir,
      repo.baseCommit,
      repo.headCommit,
      proof.files,
    )) {
      if (change.status === "A") continue;
      this.tamper.push({
        visit: this.input.visit,
        attempt: this.input.attempt,
        criterion: this.criterion.id,
        repository: repo.repository,
        file: change.path,
        change: change.status === "D" ? "deleted" : "modified",
        baseCommit: repo.baseCommit,
        headCommit: repo.headCommit,
      });
    }
  }

  /**
   * The mutation check (off unless `x-ofs.proof.mutation: true`): reverts each changed source file
   * (not a test file named in the plan) to its base version, one at a time, in a clean checkout of
   * the head commit, and runs the proof's command. The proof fails when no revert made it fail.
   */
  private async withMutation(
    proof: Extract<Proof, { type: "command" | "test" }>,
    repo: TaskRepo,
    passedReason: string,
  ) {
    if (!this.input.settings.mutation)
      return { passed: true, reason: passedReason };
    const named = new Set(
      this.input.plan.criteria.flatMap((c) =>
        c.proof?.type === "test" ? c.proof.files : [],
      ),
    );
    const changed = (
      await changedFiles(repo.dir, repo.baseCommit, repo.headCommit)
    )
      .filter((f) => !named.has(f.path))
      .toSorted((a, b) => a.path.localeCompare(b.path));
    const tried: ChangedFile[] = changed.slice(0, MUTATION_LIMIT);
    const mutation: MutationResult = {
      reverted: tried.map((f) => f.path),
      killed: [],
      survived: [],
      skipped: changed.length - tried.length,
    };
    if (tried.length > 0) {
      const done = await this.inCheckout(
        repo,
        repo.headCommit,
        "mutation",
        async (dir) => {
          for (const file of tried) {
            await restoreFile(dir, repo.baseCommit, file);
            const run = await this.run(
              `mutation ${file.path}`,
              proof.run,
              dir,
              repo.headCommit,
              proof,
            );
            (run.exitCode === 0 ? mutation.survived : mutation.killed).push(
              file.path,
            );
            await resetCheckout(dir);
          }
          return true;
        },
      );
      if (done === SETUP_FAILED)
        return {
          passed: false,
          reason: SETUP_REASON("mutation"),
          extra: { mutation },
        };
    }
    if (tried.length > 0 && mutation.killed.length === 0) {
      return {
        passed: false,
        reason: `${passedReason}, but no revert of a changed source file made it fail (mutation check: ${tried.length} reverted, 0 failed), so it may not test the change`,
        extra: { mutation },
      };
    }
    const note =
      tried.length === 0
        ? "mutation check: no changed source file to revert"
        : `mutation check: ${mutation.killed.length} of ${tried.length} reverts made it fail`;
    return {
      passed: true,
      reason: `${passedReason}; ${note}`,
      extra: { mutation },
    };
  }

  // --- running commands -----------------------------------------------------------

  /** Runs `fn` in a clean checkout of `commit`, after the factory's setup command. `SETUP_FAILED` when setup fails. */
  private async inCheckout<T>(
    repo: TaskRepo,
    commit: string,
    name: string,
    fn: (dir: string) => Promise<T>,
  ): Promise<T | typeof SETUP_FAILED> {
    return withCheckout(
      repo.dir,
      commit,
      join(this.scratch, name),
      async (dir) => {
        const setup = this.input.settings.setup;
        if (setup !== undefined) {
          const run = await this.run(
            `setup ${name}`,
            setup,
            dir,
            commit,
            undefined,
          );
          if (run.exitCode !== 0) return SETUP_FAILED;
        }
        return fn(dir);
      },
    );
  }

  private async run(
    label: string,
    command: string,
    cwd: string,
    commit: string,
    proof: { timeoutSeconds?: number } | undefined,
    extraEnv: NodeJS.ProcessEnv = {},
  ): Promise<ProofRun & { text: string }> {
    const timeoutSeconds =
      proof?.timeoutSeconds ?? DEFAULT_PROOF_TIMEOUT_SECONDS;
    const evidenceDir =
      extraEnv["OFS_EVIDENCE_DIR"] ?? join(this.scratch, "evidence");
    if (extraEnv["OFS_EVIDENCE_DIR"] === undefined)
      mkdirSync(evidenceDir, { recursive: true });
    // The cleaned environment of every command the runtime runs (decision 238): the fixed
    // list, the names the machine passes, then what the runtime sets for this command.
    const env = buildCommandEnv(this.input.commands, {
      ...this.input.env,
      OFS_TASK_ID: this.input.taskId,
      OFS_STAGE: this.input.stage,
      OFS_PROOF_CRITERION: this.criterion.id,
      OFS_PROOF_COMMIT: commit,
      OFS_EVIDENCE_DIR: evidenceDir,
      ...extraEnv,
    });
    // Proof commands are written by an agent: they run marked as an agent session, so runtime
    // commands they reach (for example `ofs answer`) treat them as one. Set after the build, so
    // that neither `commands.env.pass` nor the runtime's own `env` can bring the override back.
    env[AGENT_SESSION_MARKER] = "1";
    delete env["OFS_HUMAN_NON_INTERACTIVE"];
    // Their output is stored and shown on the sheet: they never see the agents' model
    // credentials, even when `commands.env.pass` names one (decision 238).
    for (const key of MODEL_CREDENTIALS) delete env[key];
    const started = Date.now();
    const result = await runCommand(command, {
      cwd,
      timeoutMs: timeoutSeconds * 1000,
      env,
    });
    const run: ProofRun = {
      label,
      command,
      commit,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      durationMs: Date.now() - started,
      output: this.input.store.putText(result.output, { blob: true }),
    };
    this.runs.push(run);
    return { ...run, text: result.output };
  }
}

/** Model credentials of the coding agents: removed from the environment of proof commands. */
const MODEL_CREDENTIALS: readonly string[] = [
  ...DEFAULT_BILLING_KEYS,
  "CLAUDE_CODE_OAUTH_TOKEN",
];

/** The path of `file` inside `dir`, or undefined when it would leave it. */
function inside(dir: string, file: string): string | undefined {
  const target = resolve(dir, file);
  const rel = relative(dir, target);
  return rel === "" || rel.startsWith("..") || isAbsolute(rel)
    ? undefined
    : target;
}

function exitText(run: { exitCode: number | null; timedOut: boolean }): string {
  return run.timedOut
    ? "timed out"
    : `exited with code ${run.exitCode ?? "none"}`;
}

/** How the head value misses the metric's bound, or undefined when it has none or meets it. */
function boundProblem(
  proof: Extract<Proof, { type: "metric" }>,
  head: number,
): string | undefined {
  if (proof.bound === undefined) return undefined;
  const ok =
    proof.direction === "lower" ? head <= proof.bound : head >= proof.bound;
  if (ok) return undefined;
  return `${head} is ${proof.direction === "lower" ? "above" : "below"} the bound ${proof.bound}`;
}

function round(n: number): number {
  return Math.round(n * 1e9) / 1e9;
}

/** The metric: the last non-empty line of the output, trimmed, must be a decimal number. */
function readMetric(text: string): number | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
  const last = lines[lines.length - 1];
  if (
    last === undefined ||
    !/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(last)
  )
    return undefined;
  const value = Number(last);
  return Number.isFinite(value) ? value : undefined;
}
