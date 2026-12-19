/**
 * Makes a `$OFS_HOME` for the control room's tests, screenshots and demos, with the fake agent
 * (no model, no network) and a fixed clock, so every run has the same counts, costs and texts
 * (ids, check durations and the runtime's own commit SHAs still differ between runs).
 *
 *   node dist/ui/fixture/make-fixture-home.js <dir> [--large]
 *   npm run ui:fixture -- <dir> [--large]
 *
 * `<dir>` must not exist or be empty. It gets `home/` (the `$OFS_HOME`), `factories/` (three
 * factory folders), `components/` (a local component registry) and `repos/` (their git
 * checkouts), and `fixture.json` (the manifest: which task and gate is which). Then:
 * `OFS_HOME=<dir>/home ofs ui`.
 *
 * What it holds: three factories; a task in each status (queued, running, waiting at a gate,
 * completed, failed, cancelled); open gates; a kickback; a failed check; a denied permission; a
 * retry; a cancel; a turn with no reported cost; scores of a validated and an unvalidated scorer;
 * a benchmark run of three configurations over two tasks, one of whose cells did not run and one
 * of whose configurations reported no cost; an event of an unknown type and one with a newer `schemaVersion`; a reply
 * holding markup; a proof plan with evidence and a review assignment; a task waiting at a gate
 * with an approved proof plan, so it has an evidence sheet; a task with a turn in flight (its
 * runner died mid-turn, so its log ends in a `turn.started` with no answer); a result the runtime
 * sent back because it did not match the stage's output schema; a refused command holding markup;
 * a benchmark configuration whose provider error holds the same markup.
 * The second factory also carries the improve loop: refused edge answers, reached visit limits and
 * recorded errors that repeat (one candidate, one roll-up, one pattern under the thresholds), its
 * folder in git, and three proposal records — one open on a branch, one dismissed as a patch, one
 * refused — written the way the runtime writes them, with no model asked.
 * The third factory (`release-train`)
 * is registered but never run: it holds a nested scope, three loops, a gate a command opens and a
 * worker that extends a shared component, for the factory map. `--large` adds a fourth factory
 * with 500 tasks and one task with 5,000 events.
 *
 * Human actions go through `runtime/human.ts`, nearly all as a non-interactive operator does
 * (`interactive: false`), so the log carries what such an operator leaves; one gate answer is
 * recorded as a person's at a terminal (`interactive: true`), so a reader can tell the two apart.
 * This module is not part of the control room's server and is never imported by it.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { stringify } from "yaml";
import { runCli } from "../../cli/program.js";
import { EVENT_SCHEMA_VERSION, type NewEvent } from "../../exec/events.js";
import { FakeAgent, reply, type FakeReply } from "../../exec/fake-agent.js";
import { factoryPaths } from "../../exec/home.js";
import { isSimulatedCrash } from "../../exec/errors.js";
import { rootRunId } from "../../exec/ids.js";
import type { Pattern } from "../../improve/patterns.js";
import { benchCommands, commitMessage } from "../../improve/propose.js";
import { writeProposal } from "../../improve/record-write.js";
import { improveReport } from "../../improve/read.js";
import { proposalDir, type ProposalRecord } from "../../improve/records.js";
import { Store } from "../../exec/store.js";
import type { JsonObject, TurnRequest } from "../../model/types.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { registerFactory } from "../../registry/registry.js";
import { continueTask, startTask } from "../../runtime/api.js";
import {
  agentMarker,
  answerGate,
  cancelTask,
  retryTask,
} from "../../runtime/human.js";
import { openReadHome } from "../../runtime/read.js";
import {
  openRuntime,
  type DriverFactory,
  type Runtime,
} from "../../runtime/runtime.js";

/** The fixture's clock: the last task runs on this day; "now" for the control room's tests. */
export const FIXTURE_NOW = Date.parse("2026-03-08T15:00:00.000Z");
const DAY = 86_400_000;

/** The strings of the reply that holds markup (shown as text, never run or loaded). */
export const MARKUP_SCRIPT = "<script>alert(1)</script>";
export const MARKUP_IMAGE = '<img src="http://example.invalid/x">';

/** What the Improve view needs: which factory holds the signals, and which pattern is which. */
export interface FixtureImprove {
  /** The factory the signals and the proposals are in (docs-site). */
  factory: string;
  patterns: {
    /** Reaches the thresholds and has no proposal: the view shows its `ofs improve --pattern` command. */
    candidate: string;
    /** The roll-up of the candidate and the pattern under the thresholds. */
    rollup: string;
    /** Enough tasks, too few signals: it is listed under the other patterns. */
    underThreshold: string;
    /** The pattern both the refused and the open proposal were made on. */
    proposed: string;
  };
  proposals: { open: string; dismissed: string; refused: string };
}

export interface FixtureManifest {
  home: string;
  now: string;
  factories: Record<
    "storefront" | "docs" | "release",
    { id: string; name: string }
  > & { bulk?: { id: string; name: string } };
  tasks: Record<string, string>;
  gates: Record<string, string>;
  injected: { unknownType: string; newerSchema: string };
  improve: FixtureImprove;
  large?: { bigTask: string; bulkTasks: number; bigTaskEvents: number };
}

export interface FixtureOptions {
  /** Also make the large case: 500 tasks in a third factory and one task with 5,000 events. */
  large?: boolean;
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

const GIT_ENV = {
  GIT_AUTHOR_NAME: "fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_NAME: "fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  GIT_AUTHOR_DATE: "2026-03-01T08:00:00Z",
  GIT_COMMITTER_DATE: "2026-03-01T08:00:00Z",
  GIT_CONFIG_NOSYSTEM: "1",
};

function git(dir: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args],
    {
      cwd: dir,
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, ...GIT_ENV },
    },
  ).trim();
}

function write(root: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}

function makeRepo(
  dir: string,
  remote: string,
  files: Record<string, string>,
): string {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  write(dir, files);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "initial");
  git(dir, "remote", "add", "origin", remote);
  return dir;
}

function storefrontFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "storefront",
      description:
        "Changes to the shop front end, approved by a person before they ship.",
      repositories: [{ owner: "example-org", name: "storefront" }],
      workerDefaults: { model: "fixture-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "plan" },
        stages: {
          plan: {
            worker: "planner",
            prompt: "Write a short plan for the request.",
            outputs: "A plan.",
            to: "implement",
          },
          implement: {
            worker: "implementer",
            prompt: "Make the change and write change.txt.",
            outputs: "A summary of the change.",
            "x-ofs": {
              maxAttempts: 2,
              checks: [{ name: "change-file", run: "test -f change.txt" }],
              outputSchema: {
                type: "object",
                required: ["summary"],
                properties: { summary: { type: "string" } },
              },
            },
            gates: {
              ship: {
                prompt: "Ship this change to the storefront?",
                outputs: "approve or reject",
                "x-ofs": { answers: ["approve", "reject"] },
              },
            },
            to: [
              {
                stage: "plan",
                when: "A person rejected the change at the ship gate.",
              },
              { stage: "report", when: "A person approved the change." },
            ],
          },
          report: {
            worker: "foreman",
            prompt: "Report what was done in one line.",
            outputs: "A one-line report.",
            to: "end",
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou run the storefront factory.\n",
    "workers/planner/worker.md":
      "---\ndescription: Plans changes.\n---\nYou plan changes.\n",
    "workers/implementer/worker.md":
      "---\ndescription: Implements changes.\n---\nYou implement changes.\n",
  });
  return dir;
}

function docsFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "docs-site",
      description:
        "Documentation changes with a proof plan and an independent review.",
      repositories: [{ owner: "example-org", name: "docs" }],
      workerDefaults: { model: "fixture-model" },
      scorerDefaults: { model: "fixture-judge" },
      "x-ofs": { risk: { default: "medium" } },
      blueprint: {
        worker: "foreman",
        start: { to: "plan" },
        stages: {
          plan: {
            worker: "planner",
            prompt:
              "Write the acceptance criteria and how each will be proven.",
            outputs: "The acceptance criteria and their proofs.",
            "x-ofs": { proofPlan: { gate: "approve-plan" }, maxAttempts: 1 },
            gates: {
              "approve-plan": {
                prompt: "Approve the proof plan?",
                outputs: "approve or revise",
                "x-ofs": { answers: ["approve", "revise"] },
              },
            },
            to: "implement",
          },
          implement: {
            worker: "implementer",
            prompt: "Make the change.",
            outputs: "A summary.",
            "x-ofs": { evidence: "collect", maxAttempts: 1 },
            // A gate after the evidence is collected: its task has an evidence sheet to read.
            gates: {
              publish: {
                prompt: "Publish this documentation change?",
                outputs: "publish or revise",
                "x-ofs": { answers: ["publish", "revise"] },
              },
            },
            to: "review",
          },
          review: {
            worker: "reviewer",
            prompt: "Check that the page reads well.",
            "x-ofs": { review: true },
            to: [
              { stage: "implement", when: "The review requested changes." },
              { stage: "end", when: "The review approved the change." },
            ],
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou run the docs factory.\n",
    "workers/planner/worker.md":
      "---\ndescription: Plans changes.\n---\nYou plan changes.\n",
    "workers/implementer/worker.md":
      "---\ndescription: Writes documentation.\nx-role: worker\n---\nYou write documentation.\n",
    "workers/reviewer/worker.md":
      "---\ndescription: Reviews changes.\nx-role: reviewer\n---\nYou review changes.\n",
    "scorers/docs-quality/scorer.md": [
      "---",
      "name: Docs quality",
      "description: Whether the change is correct and verified.",
      "workers:",
      "  - implementer",
      "labels:",
      "  - value: solid",
      "    score: 1",
      "    description: Correct, in scope, verified.",
      "  - value: weak",
      "    score: 0",
      "    description: Wrong or unverified.",
      "passingScore: 0.75",
      "samplingRate: 100",
      "x-ofs:",
      "  validation:",
      "    minSamples: 1",
      "    minAgreement: 0.5",
      "---",
      "Judge whether the documentation change is correct and verified.",
      "",
    ].join("\n"),
    "scorers/clarity/scorer.md": [
      "---",
      "name: Clarity",
      "description: Whether the page reads clearly.",
      "workers:",
      "  - implementer",
      "labels:",
      "  - value: clear",
      "    score: 1",
      "    description: Reads clearly.",
      "  - value: unclear",
      "    score: 0",
      "    description: Hard to follow.",
      "passingScore: 0.5",
      "samplingRate: 100",
      "---",
      "Judge whether the page reads clearly.",
      "",
    ].join("\n"),
    // Two exercises and three configurations, so a run compares models over the same tasks: one
    // that does both, one that misses the second, and one the provider refuses on the second.
    "benchmarks/smoke/suite.yaml": stringify({
      name: "Smoke",
      description: "Two tiny exercises, three configurations.",
      worker: "implementer",
      configurations: [
        {
          name: "careful",
          workers: [{ worker: "implementer", model: "fixture-careful" }],
        },
        {
          name: "thrifty",
          workers: [{ worker: "implementer", model: "fixture-thrifty" }],
        },
        {
          name: "fast",
          workers: [{ worker: "implementer", model: "fixture-fast" }],
        },
      ],
      tasks: ["hello", "greeting"],
    }),
    "benchmarks/smoke/tasks/hello.yaml": stringify({
      title: "Write a hello page",
      prompt: "Write hello.md with a greeting.",
      successCriteria: "hello.md exists.",
      "x-ofs": { checks: [{ name: "page", run: "test -f hello.md" }] },
    }),
    "benchmarks/smoke/tasks/greeting.yaml": stringify({
      title: "Write a greeting for a new reader",
      prompt: "Write greeting.md with a greeting for a first-time reader.",
      successCriteria: "greeting.md exists and greets the reader.",
      "x-ofs": { checks: [{ name: "page", run: "test -f greeting.md" }] },
    }),
  });
  return dir;
}

/**
 * A local component registry beside the factories, so one factory can `extends` a shared worker
 * without a network: `components/workers/<roster>/<name>/agent.md`.
 */
function componentRegistry(dir: string): string {
  write(dir, {
    "workers/core/triage/agent.md": [
      "---",
      "version: 1.0.0",
      "description: Sorts a request into a lane and says what the build must produce.",
      "agentType: CUSTOM",
      "harness:",
      "  type: claude-code",
      "  model: fixture-model",
      "---",
      "You sort each request into a lane and write down what the build has to produce.",
      "",
      '<slot name="additional_instructions" description="Extra guidance from the factory."/>',
      "",
    ].join("\n"),
  });
  return dir;
}

/**
 * The third factory: a nested build scope, three loops, a gate that a command opens, per-stage
 * visit limits and a worker that extends a shared component. It is registered but never run, so
 * the map view has a blueprint with structure in it while the other two carry the live tasks.
 */
function releaseFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "release-train",
      description:
        "Triage, a nested build scope with a rework loop, and a release a person cuts.",
      repositories: [{ owner: "example-org", name: "platform" }],
      workerDefaults: { model: "fixture-model" },
      "x-ofs": {
        sources: [{ path: "../../components" }],
        defaults: { maxAttempts: 2, maxVisits: 4 },
        // A factory rule on top of the runtime's policy: the map shows where each rule came from.
        permissions: {
          rules: [
            {
              action: "deny",
              kinds: ["execute"],
              commands: ["\\bnpm\\b[^;&|\\n]*\\bpublish\\b"],
              reason:
                "publishing a package is a person’s decision, not an agent’s",
            },
          ],
        },
      },
      blueprint: {
        worker: "foreman",
        start: {
          to: [
            {
              stage: "triage",
              when: "The request asks for a change to the platform.",
            },
            {
              stage: "answer",
              when: "The request is a question and needs no change.",
            },
          ],
        },
        stages: {
          triage: {
            worker: "triager",
            prompt:
              "Sort the request into a lane and write down what the build must produce.",
            outputs: "The lane and the acceptance criteria.",
            "x-ofs": { maxVisits: 3 },
            to: [
              { stage: "build", when: "The request is ready to build." },
              {
                stage: "clarify",
                when: "The request is missing something the build needs.",
              },
            ],
          },
          clarify: {
            worker: "foreman",
            prompt:
              "Ask the requester for the missing detail and record the answer.",
            outputs:
              "The missing detail, or a note that the request was dropped.",
            gates: {
              detail: {
                prompt:
                  "The request is missing a detail. Add it, or drop the request.",
                outputs: "added or drop",
                "x-ofs": { answers: ["added", "drop"] },
              },
            },
            to: [
              { stage: "triage", when: "A person added the missing detail." },
              { stage: "end", when: "A person dropped the request." },
            ],
          },
          // A nested scope: the builder drives it, and one of its stages runs on another worker.
          build: {
            worker: "builder",
            inputs: "The acceptance criteria from triage.",
            outputs: "The build result and what proved it.",
            start: { to: "compile" },
            stages: {
              compile: {
                worker: "builder",
                prompt: "Make the change and build the platform.",
                outputs: "A summary of the change.",
                "x-ofs": {
                  checks: [
                    {
                      name: "build",
                      run: "test -f build.ok",
                      timeoutSeconds: 300,
                    },
                  ],
                  maxVisits: 4,
                },
                to: "verify",
              },
              verify: {
                worker: "verifier",
                prompt:
                  "Run the acceptance checks against the build and say which criteria passed.",
                outputs: "Which criteria passed, and the evidence for each.",
                "x-ofs": {
                  session: "fresh",
                  checks: [{ name: "acceptance", run: "test -f verified.ok" }],
                },
                gates: {
                  waiver: {
                    when: "A criterion failed and the release still has to go out today.",
                    prompt:
                      "One criterion failed. Waive it, or send the build back?",
                    outputs: "waive or rework",
                    "x-ofs": { answers: ["waive", "rework"] },
                  },
                },
                to: [
                  {
                    stage: "compile",
                    when: "A criterion failed and nobody waived it.",
                  },
                  {
                    stage: "end",
                    when: "Every criterion passed, or a person waived the one that failed.",
                  },
                ],
              },
            },
            to: "release",
          },
          release: {
            worker: "foreman",
            prompt: "Cut the release and write the notes.",
            outputs: "The release notes.",
            gates: {
              // A gate a command opens, not a person's judgement and not the scope worker's.
              cut: {
                prompt: "Cut the release?",
                outputs: "release or hold",
                "x-ofs": {
                  answers: ["release", "hold"],
                  openIf: { run: "test -f build.ok" },
                },
              },
            },
            to: [
              { stage: "build", when: "A person held the release." },
              {
                stage: "announce",
                when: "A person cut the release, or the gate never opened.",
              },
            ],
          },
          announce: {
            worker: "foreman",
            prompt: "Announce what shipped, in one paragraph.",
            outputs: "The announcement.",
            to: "end",
          },
          answer: {
            worker: "foreman",
            prompt: "Answer the question directly.",
            outputs: "The answer.",
            to: "end",
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou run the release train.\n",
    "workers/triager/worker.md":
      "---\nextends: warp/core/triage@^1\ndescription: Sorts requests into lanes.\n---\nYou also name the repository each lane touches.\n",
    "workers/builder/worker.md":
      "---\ndescription: Builds the platform.\n---\nYou build the platform and keep the build green.\n",
    "workers/verifier/worker.md":
      "---\ndescription: Checks a build against the acceptance criteria.\nx-role: reviewer\n---\nYou check a build against its acceptance criteria.\n",
  });
  return dir;
}

function bulkFactory(dir: string): string {
  write(dir, {
    "factory.yaml": stringify({
      schemaVersion: "0.2.0",
      name: "bulk-imports",
      description: "A factory with many tasks (the large fixture).",
      repositories: [],
      workerDefaults: { model: "fixture-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "import" },
        stages: {
          import: {
            worker: "foreman",
            prompt: "Import one batch.",
            outputs: "A count.",
            to: "end",
          },
        },
      },
    }),
    "workers/foreman/worker.md":
      "---\nworkerRole: foreman\n---\nYou import batches.\n",
  });
  return dir;
}

// ---------------------------------------------------------------------------
// The scripted agent: what each task's turns answer, by task
// ---------------------------------------------------------------------------

type Behaviour = (turn: TurnRequest) => FakeReply | undefined;

const COST = (usd: number, input: number, output: number) => ({
  costUsd: usd,
  inputTokens: input,
  outputTokens: output,
});

const PLAN_PROOF: JsonObject = {
  criteria: [
    {
      id: "c1",
      text: "The limits page names the limit of 600 requests per minute",
      proof: {
        type: "test",
        run: "sh tests/limits.test.sh",
        files: ["tests/limits.test.sh"],
      },
    },
    {
      id: "c2",
      text: "The page reads well for a first-time reader",
      proof: {
        type: "human",
        instructions: "Read docs/limits.md once, start to end.",
      },
    },
  ],
};

const DOCS_CHANGE = {
  "docs/limits.md":
    "# Rate limits\n\nEach API key may make 600 requests per minute.\n",
  "tests/limits.test.sh": 'grep -q "600 requests per minute" docs/limits.md\n',
};

class Script {
  /** taskId -> behaviour; unknown tasks get the defaults. */
  readonly byTask = new Map<string, Behaviour>();
  /** Tasks whose ship gate a person rejects on the first visit (the kickback). */
  readonly kickback = new Set<string>();
  private readonly sentBack = new Set<string>();
  /**
   * Which benchmark task a trial's task is, by task id. A re-ask carries only the stage's
   * complaint, not the request, so the exercise is read from the first turn and remembered: the
   * reply then depends on the trial, not on the order its turns came in.
   */
  private readonly benchTask = new Map<string, string>();

  driver: DriverFactory = (ctx) =>
    new FakeAgent((turn) => this.answer(turn), { sessions: ctx.sessions });

  answer(turn: TurnRequest): FakeReply {
    const special = this.byTask.get(turn.taskId)?.(turn);
    if (special) return special;
    const stage = turn.meta.stage;
    if (turn.kind === "judge") {
      // The built-in correctness judge of a benchmark trial has two labels of its own, and it
      // reads the code checks: a trial whose check failed is a `fail`.
      if (turn.worker.id === "scorer:correctness") {
        const failed = turn.prompt.includes("failed, exit");
        return {
          result: {
            label: failed ? "fail" : "pass",
            reason: failed
              ? "A code check of the task failed, so a success criterion is not met."
              : "The code checks passed and the change meets every success criterion.",
          },
          usage: COST(0.0042, 900, 60),
        };
      }
      const clarity = turn.worker.id.includes("clarity");
      return {
        result: {
          label: clarity ? "clear" : "solid",
          reason: clarity
            ? "The page is short and direct."
            : "The change is correct and the check proves it.",
        },
        usage: COST(0.0042, 900, 60),
      };
    }
    if (turn.kind === "edge") {
      if (stage === "implement") {
        // The kickback task's first ship answer is a rejection: back to plan once, then on.
        const back =
          this.kickback.has(turn.taskId) && !this.sentBack.has(turn.taskId);
        if (back) this.sentBack.add(turn.taskId);
        return back
          ? reply.edge(
              1,
              "The person rejected the change, so it goes back to planning.",
            )
          : reply.edge(2, "The person approved the change.");
      }
      if (stage === "review")
        return reply.edge(2, "The review approved the change.");
      return reply.edge(1);
    }
    switch (stage) {
      case "plan":
        if (turn.worker.id === "planner" && turn.prompt.includes("proven"))
          return {
            ...reply.done({ "x-proof": PLAN_PROOF }),
            usage: COST(0.0311, 2400, 380),
          };
        return {
          ...reply.done(
            { plan: "Change the template, then check the page." },
            { text: "Plan: change the template, then check the page." },
          ),
          usage: COST(0.0124, 1800, 140),
        };
      case "implement":
        if (turn.worker.harness.model === "fixture-author") {
          return {
            ...reply.done(
              { summary: "Documented the rate limit." },
              {
                files: DOCS_CHANGE,
                text: "Wrote docs/limits.md and a test for it.",
              },
            ),
            usage: COST(0.0587, 5200, 610),
          };
        }
        return {
          ...reply.done(
            { summary: "Changed the template and wrote change.txt." },
            {
              files: { "change.txt": "ready\n" },
              text: "Done. I changed the template and ran the page locally.",
            },
          ),
          toolCalls: [
            {
              kind: "read",
              title: "Read src/templates/product.html",
              permission: "allowed",
            },
            {
              kind: "execute",
              title: "npm test",
              command: "npm test",
              permission: "allowed",
            },
          ],
          usage: COST(0.0843, 7300, 920),
        };
      case "review":
        return {
          result: {
            status: "done",
            outputs: { verdict: "approved", findings: [] },
          },
          text: "The change matches the criteria.",
          usage: COST(0.0219, 3100, 120),
        };
      case "report":
        // A turn with no usage: its cost is "not reported", never zero.
        return reply.done(
          { report: "Shipped." },
          { text: "Shipped the change." },
        );
      case "benchmark": {
        // The benchmark suite's three configurations over its two tasks: `careful` does both and
        // its adapter reports a cost; `thrifty` is cheaper and misses the second task's check;
        // `fast` is a model the account cannot use, so its second trial measured nothing at all
        // and is an error that did not run (docs/measure.md).
        const seen = this.benchTask.get(turn.taskId);
        const slug =
          seen ?? (turn.prompt.includes("greeting.md") ? "greeting" : "hello");
        if (seen === undefined) this.benchTask.set(turn.taskId, slug);
        const greeting = slug === "greeting";
        const files: Record<string, string> = greeting
          ? {
              "greeting.md":
                "# Hello there\n\nNew here? Start with the tour.\n",
            }
          : { "hello.md": "# Hello\n" };
        const wrote = `Wrote ${greeting ? "greeting.md" : "hello.md"}.`;
        switch (turn.worker.harness.model) {
          case "fixture-fast":
            // The provider's error passed through as the whole reply: no result block, no tool
            // call, nothing changed, so there is nothing this trial measured. Its message holds
            // markup, so the views have a run file value that must be shown as text.
            if (greeting) {
              return reply.raw(
                JSON.stringify({
                  error: {
                    code: "model_not_found",
                    message: `the model fixture-fast is not available to this account ${MARKUP_SCRIPT}`,
                  },
                }),
              );
            }
            // It did the work, but the adapter reported no usage: the cost is "not reported".
            return reply.done({ summary: wrote }, { files, text: wrote });
          case "fixture-thrifty":
            if (greeting)
              return {
                ...reply.done(
                  { summary: "Left the greeting alone." },
                  {
                    text: "I could not tell where the greeting belongs, so I changed nothing.",
                  },
                ),
                usage: COST(0.0061, 700, 40),
              };
            return {
              ...reply.done({ summary: wrote }, { files, text: wrote }),
              usage: COST(0.0074, 800, 55),
            };
          default:
            return {
              ...reply.done({ summary: wrote }, { files, text: wrote }),
              usage: COST(greeting ? 0.0214 : 0.0177, 2100, 240),
            };
        }
      }
      case "import":
        return { ...reply.done({ count: 1 }), usage: COST(0.001, 100, 10) };
      default:
        return reply.done({});
    }
  }
}

// ---------------------------------------------------------------------------
// The fixture
// ---------------------------------------------------------------------------

/** `process.env` without the markers of an agent session or a coding agent (`human.ts` refuses inside one), plus `extra`. */
function operatorEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (
    let marker = agentMarker(env);
    marker !== undefined;
    marker = agentMarker(env)
  )
    delete env[marker];
  delete env["OFS_AGENT_SESSION"];
  return { ...env, ...extra };
}

/** A clock that ticks one second per call; `at` moves it (to spread tasks over days). */
class Clock {
  private t = FIXTURE_NOW - 6 * DAY;
  now = (): number => (this.t += 1000);
  at(dayOffset: number, hour: number, minute = 0): void {
    this.t = Date.UTC(2026, 2, 8 + dayOffset, hour, minute);
  }
}

/** How nearly every human action of the fixture is recorded: a script operator, never a person. */
const NON_INTERACTIVE = { interactive: false } as const;
/** One answer is recorded as typed by a person at a terminal, so the numbers can count the two apart. */
const INTERACTIVE = { interactive: true } as const;

export async function makeFixtureHome(
  dir: string,
  options: FixtureOptions = {},
): Promise<FixtureManifest> {
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).length > 0) throw new Error(`${dir} is not empty`);
  const root = realpathSync(dir);
  const home = join(root, "home");
  mkdirSync(home);
  const clock = new Clock();
  const script = new Script();
  const env = operatorEnv({ OFS_HOME: home, OFS_NO_OPEN: "1" });
  const runtimeOptions = {
    env,
    driverFactory: script.driver,
    now: clock.now,
    pollMs: 20,
  };

  // Machine config: roles for the review stage (the reviewer on another model family). The
  // reviewer role lists a second candidate, so the map shows that the review policy picks one of
  // them per task rather than always the first.
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      roles: {
        worker: { adapter: "claude-code", model: "fixture-author" },
        reviewer: {
          adapter: "codex",
          model: "fixture-reviewer",
          candidates: [
            { adapter: "claude-code", model: "fixture-second-reviewer" },
          ],
        },
      },
    }),
  );
  const shopRepo = makeRepo(
    join(root, "repos", "storefront"),
    "https://github.com/example-org/storefront.git",
    {
      "README.md": "# storefront\n",
      "src/templates/product.html": "<main></main>\n",
    },
  );
  const docsRepo = makeRepo(
    join(root, "repos", "docs"),
    "https://github.com/example-org/docs.git",
    {
      "README.md": "# docs\n",
      "docs/limits.md": "# Rate limits\n\nTo be written.\n",
    },
  );
  const platformRepo = makeRepo(
    join(root, "repos", "platform"),
    "https://github.com/example-org/platform.git",
    { "README.md": "# platform\n" },
  );
  componentRegistry(join(root, "components"));
  const shopDir = storefrontFactory(join(root, "factories", "storefront"));
  const docsDir = docsFactory(join(root, "factories", "docs-site"));
  const releaseDir = releaseFactory(join(root, "factories", "release-train"));
  const shop = (
    await registerFactory(shopDir, {
      env,
      checkouts: { "example-org/storefront": shopRepo },
    })
  ).factory;
  const docs = (
    await registerFactory(docsDir, {
      env,
      checkouts: { "example-org/docs": docsRepo },
    })
  ).factory;
  // Registered, never run: the map shows its blueprint, and the overview shows an empty card.
  const release = (
    await registerFactory(releaseDir, {
      env,
      checkouts: { "example-org/platform": platformRepo },
    })
  ).factory;

  const tasks: Record<string, string> = {};
  const gates: Record<string, string> = {};
  /** The id of the task started for `role`; every role is started before it is read. */
  const taskOf = (role: string): string => {
    const id = tasks[role];
    if (id === undefined) throw new Error(`no task was started for ${role}`);
    return id;
  };
  const runtime = openRuntime(runtimeOptions);
  const start = async (factory: string, request: string, detach = false) => {
    const { task } = await startTask(runtime, { factory, request, detach });
    return task.id;
  };
  const openGateOf = (taskId: string): string => {
    const gate = runtime
      .store(findEntry(runtime, taskId))
      .listGates({ taskId, status: "open" })[0];
    if (!gate) throw new Error(`task ${taskId} has no open gate`);
    return gate.id;
  };
  const answer = async (
    taskId: string,
    choice: string,
    text?: string,
    who: { interactive: boolean } = NON_INTERACTIVE,
  ) => {
    const gateId = openGateOf(taskId);
    const gateAnswer: Parameters<typeof answerGate>[2] = { choice };
    if (text !== undefined) gateAnswer.text = text;
    answerGate(runtime, gateId, gateAnswer, who);
    await continueTask(runtime, taskId);
    return gateId;
  };

  try {
    // Day -6: a completed task (plan, implement, ship approved, report with no reported cost).
    // Its first implement result leaves out the summary the stage's output schema requires, so
    // the runtime sends it back (`output.rejected`) and takes the second attempt.
    clock.at(-6, 9);
    tasks["completed"] = await start(
      "storefront",
      "Add a size guide to the product page\n\nShow a table of sizes under the size picker.",
      true,
    );
    let summarised = false;
    script.byTask.set(tasks["completed"], (turn) => {
      if (turn.meta.stage !== "implement" || summarised) return undefined;
      summarised = true;
      return {
        ...reply.done(
          { note: "Added the size table." },
          {
            files: { "change.txt": "ready\n" },
            text: "Added the size table under the size picker.",
          },
        ),
        usage: COST(0.0218, 2600, 190),
      };
    });
    await continueTask(runtime, tasks["completed"]);
    // The one answer of the fixture a person typed at a terminal; every other one is a script's.
    gates["completedShip"] = await answer(
      tasks["completed"],
      "approve",
      undefined,
      INTERACTIVE,
    );

    // Day -5: a kickback: a person rejects at ship, the work goes back to plan, then ships.
    clock.at(-5, 10);
    tasks["kickback"] = await start(
      "storefront",
      "Show the delivery estimate on the cart page",
      true,
    );
    script.kickback.add(tasks["kickback"]);
    await continueTask(runtime, tasks["kickback"]);
    gates["kickbackReject"] = await answer(
      tasks["kickback"],
      "reject",
      "The estimate must use the warehouse zone, not the browser locale.",
    );
    gates["kickbackApprove"] = await answer(tasks["kickback"], "approve");

    // Day -4: a failed task: the check fails on both attempts; a permission is denied.
    clock.at(-4, 11);
    tasks["failed"] = await start(
      "storefront",
      'Rename the checkout button to "Pay now"',
      true,
    );
    script.byTask.set(tasks["failed"], (turn) =>
      turn.meta.stage === "implement"
        ? {
            ...reply.done(
              { summary: "Renamed the button." },
              { text: "I could not run the build: the command was denied." },
            ),
            toolCalls: [
              {
                kind: "execute",
                title: "rm -rf build && npm run build",
                command: "rm -rf build && npm run build",
                permission: "denied",
              },
              // A refused command that holds markup: every view shows it as text, never as markup.
              {
                kind: "execute",
                title: `echo "${MARKUP_SCRIPT}" > index.html`,
                command: `echo "${MARKUP_SCRIPT}" > index.html`,
                permission: "denied",
              },
            ],
            usage: COST(0.0391, 4100, 300),
          }
        : undefined,
    );
    await continueTask(runtime, tasks["failed"]);

    // Day -3: a retry: fails, a person retries, then it reaches the ship gate and is approved.
    clock.at(-3, 9, 30);
    tasks["retried"] = await start(
      "storefront",
      "Fix the currency rounding in order totals",
      true,
    );
    let fixed = false;
    script.byTask.set(tasks["retried"], (turn) =>
      turn.meta.stage === "implement" && !fixed
        ? {
            ...reply.done(
              { summary: "Rounded totals." },
              { text: "Rounded the totals." },
            ),
            usage: COST(0.0275, 3000, 210),
          }
        : undefined,
    );
    await continueTask(runtime, tasks["retried"]);
    fixed = true;
    clock.at(-3, 14);
    retryTask(runtime, tasks["retried"], {
      ...NON_INTERACTIVE,
      note: "The rounding helper is fixed upstream; try again.",
    });
    await continueTask(runtime, tasks["retried"]);
    gates["retriedShip"] = await answer(tasks["retried"], "approve");

    // Day -2: a cancelled task: it reached its gate and a person cancelled it.
    clock.at(-2, 16);
    tasks["cancelled"] = await start(
      "storefront",
      "Move product images to the new image host",
    );
    gates["cancelledShip"] = openGateOf(tasks["cancelled"]);
    cancelTask(runtime, tasks["cancelled"], {
      ...NON_INTERACTIVE,
      reason: "Superseded by the image pipeline work.",
    });

    // Day -1, docs-site: a proof plan approved at a gate, evidence collected, a reviewer assigned.
    clock.at(-1, 9);
    tasks["proof"] = await start("docs-site", "Document the API rate limits");
    gates["proofPlan"] = await answer(tasks["proof"], "approve");
    gates["proofPublish"] = await answer(tasks["proof"], "publish");
    clock.at(-1, 13);
    tasks["proofSecond"] = await start(
      "docs-site",
      "Explain how rate limits reset",
    );
    gates["proofSecondPlan"] = await answer(tasks["proofSecond"], "approve");
    gates["proofSecondPublish"] = await answer(tasks["proofSecond"], "publish");

    // Today: a gate left open whose reply holds markup, and a second open gate in docs-site.
    clock.at(0, 8, 15);
    tasks["waiting"] = await start(
      "storefront",
      "Add a gift message field to checkout",
      true,
    );
    script.byTask.set(tasks["waiting"], (turn) =>
      turn.meta.stage === "implement"
        ? {
            ...reply.done(
              {
                summary: `Added the field. Its preview renders ${MARKUP_SCRIPT} as text.`,
              },
              {
                files: { "change.txt": "ready\n" },
                text: `Added the gift message field. A message such as ${MARKUP_SCRIPT} or ${MARKUP_IMAGE} is escaped before it is shown.`,
              },
            ),
            usage: COST(0.0712, 6400, 830),
          }
        : undefined,
    );
    await continueTask(runtime, tasks["waiting"]);
    gates["waitingShip"] = openGateOf(tasks["waiting"]);

    // Today: a docs task whose proof plan a person approved, left at the publish gate. Its
    // evidence sheet is what the inbox shows in a frame.
    clock.at(0, 9);
    tasks["proofWaiting"] = await start(
      "docs-site",
      "Document the webhook retry limits",
    );
    gates["proofWaitingPlan"] = await answer(tasks["proofWaiting"], "approve");
    gates["proofWaitingPublish"] = openGateOf(tasks["proofWaiting"]);

    clock.at(0, 10);
    tasks["docsWaiting"] = await start(
      "docs-site",
      "Fix the broken links in the API guide",
    );
    gates["docsWaitingPlan"] = openGateOf(tasks["docsWaiting"]);

    // Today: a task left running (its runner died mid-turn, so its implement turn is still in
    // flight: a `turn.started` with no `turn.completed`), and a queued one.
    clock.at(0, 11);
    tasks["running"] = await start(
      "storefront",
      "Speed up the search results page",
      true,
    );
    script.byTask.set(tasks["running"], (turn) =>
      turn.meta.stage === "implement" ? { crash: true } : undefined,
    );
    try {
      await continueTask(runtime, tasks["running"]);
    } catch (error) {
      if (
        !isSimulatedCrash(error) &&
        !(error instanceof Error && isSimulatedCrash(error.cause))
      )
        throw error;
    }
    clock.at(0, 12);
    tasks["queued"] = await start(
      "storefront",
      "Translate the footer into German",
      true,
    );
  } finally {
    await runtime.close();
  }

  // Scores: docs-quality (validated after a person's labels agree) and clarity (never validated).
  const cli = async (args: string[]) => {
    let out = "";
    let err = "";
    const code = await runCli(
      args,
      { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
      { env, runtime: runtimeOptions, interactive: false },
    );
    if (code !== 0)
      throw new Error(`ofs ${args.join(" ")} exited ${code}: ${err}${out}`);
    return out;
  };
  clock.at(-1, 18);
  await cli(["score", taskOf("proof"), "--factory", "docs-site"]);
  const labels = join(root, "labels.yaml");
  writeFileSync(labels, stringify({ [taskOf("proof")]: "solid" }));
  await cli([
    "score",
    "agreement",
    "docs-quality",
    "--labels",
    labels,
    "--factory",
    "docs-site",
  ]);
  clock.at(0, 9);
  await cli(["score", taskOf("proofSecond"), "--factory", "docs-site"]);
  // A benchmark run (its trial tasks live in the factory's separate benchmark area).
  clock.at(0, 9, 30);
  await cli(["bench", "smoke", "--factory", "docs-site"]);

  // Two events this version does not read as their type: an unknown type and a newer schemaVersion.
  const shopPaths = factoryPaths({ name: shop.name, root: shop.path }, env);
  const injected = injectEvents(
    shopPaths.stateDb,
    shop.id,
    taskOf("completed"),
  );

  // The improve loop of docs-site: signals that repeat, and three proposals (no model is asked).
  const improve = await makeImprove({
    env,
    clock,
    entry: docs,
    tasks: {
      candidate: [
        taskOf("proof"),
        taskOf("proofSecond"),
        taskOf("proofWaiting"),
      ],
      underThreshold: [taskOf("proof"), taskOf("docsWaiting")],
      visitLimit: [taskOf("proof"), taskOf("proof"), taskOf("proofSecond")],
      dismissed: [
        taskOf("proof"),
        taskOf("proofSecond"),
        taskOf("proofWaiting"),
      ],
    },
  });

  const manifest: FixtureManifest = {
    home,
    now: new Date(FIXTURE_NOW).toISOString(),
    factories: {
      storefront: { id: shop.id, name: shop.name },
      docs: { id: docs.id, name: docs.name },
      release: { id: release.id, name: release.name },
    },
    tasks,
    gates,
    injected,
    improve,
  };
  if (options.large)
    manifest.large = await makeLarge(root, env, clock, script, manifest);
  writeFileSync(
    join(root, "fixture.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  return manifest;
}

function findEntry(runtime: Runtime, taskId: string) {
  for (const entry of runtime.factories())
    if (runtime.store(entry).getTask(taskId)) return entry;
  throw new Error(`no task ${taskId}`);
}

function injectEvents(
  stateDb: string,
  factoryId: string,
  taskId: string,
): FixtureManifest["injected"] {
  const db = new DatabaseSync(stateDb);
  try {
    const last = db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events")
      .get();
    const max = Number(last?.["seq"]);
    const base = { factoryId, taskId, runId: rootRunId(taskId) };
    const unknown = {
      schemaVersion: EVENT_SCHEMA_VERSION,
      id: "e-fixtureunk1",
      seq: max + 1,
      time: "2026-03-02T09:30:00.000Z",
      ...base,
      type: "deploy.announced",
      payload: {
        environment: "staging",
        note: "An event type from a later runtime version.",
      },
    };
    const newer = {
      schemaVersion: EVENT_SCHEMA_VERSION + 1,
      id: "e-fixturenew1",
      seq: max + 2,
      time: "2026-03-02T09:30:01.000Z",
      ...base,
      stage: "report",
      type: "stage.ended",
      payload: { visit: 1, headCommit: null, summary: { lines: 3 } },
    };
    const insert = db.prepare(
      "INSERT INTO events (seq, id, task_id, type, body) VALUES (?, ?, ?, ?, ?)",
    );
    for (const e of [unknown, newer])
      insert.run(e.seq, e.id, taskId, e.type, JSON.stringify(e));
    return { unknownType: unknown.id, newerSchema: newer.id };
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// The improve loop: signals that repeat, and three proposal records
// ---------------------------------------------------------------------------

/**
 * The edge answers the runtime refused, the visit limits it reached and the errors it recorded in
 * docs-site: the fake agent never does any of these, so they are appended to the log the way the
 * unknown-type events above are. Together they make one candidate, one roll-up, one pattern under
 * the thresholds, and one pattern whose signals a dismissed proposal used up.
 */
const IMPROVE_SIGNALS = {
  /** Three tasks, one reason: a candidate (3 signals from 3 tasks). */
  noOption:
    "the edge answer names no option of this stage: there is no stage rewrite",
  /** Two tasks, another reason at the same stage: under the thresholds, and the roll-up's second member. */
  empty: "the edge answer is empty: the worker replied with no choice at all",
} as const;

/** The agent's own words in the open proposal: they quote the log, markup and all, and are shown as text. */
const IMPROVE_SUMMARY = [
  `The review stage sends the work back to implement whenever it has anything to say, so a task goes round until it runs out of visits (one reply ended in ${MARKUP_SCRIPT}).`,
  "The review prompt now says to ask for changes once and to list everything it wants in that one answer.",
].join(" ");

interface ImproveInput {
  env: NodeJS.ProcessEnv;
  clock: Clock;
  entry: RegisteredFactory;
  /** The tasks the signals are recorded on. */
  tasks: {
    candidate: string[];
    underThreshold: string[];
    visitLimit: string[];
    dismissed: string[];
  };
}

/** `p-<pattern>-<n>` record of a proposal, with everything the runtime puts in one. */
function improveRecord(input: {
  id: string;
  entry: RegisteredFactory;
  pattern: Pattern;
  createdAt: string;
  state: ProposalRecord["state"];
  mode: ProposalRecord["mode"];
  git?: ProposalRecord["git"];
  patch?: ProposalRecord["patch"];
  turns: ProposalRecord["turns"];
  cost: ProposalRecord["cost"];
  files: string[];
  summary: string;
  changes: ProposalRecord["changes"];
  bench: ProposalRecord["bench"];
  dismissed?: ProposalRecord["dismissed"];
}): ProposalRecord {
  const p = input.pattern;
  // Optional parts, each in the place the runtime writes it.
  const rollup: Pick<ProposalRecord["pattern"], "rollup"> = {};
  if (p.rollup) rollup.rollup = p.rollup;
  const where: Pick<ProposalRecord, "git" | "patch"> = {};
  if (input.git) where.git = input.git;
  if (input.patch) where.patch = input.patch;
  const record: ProposalRecord = {
    schemaVersion: 1,
    id: input.id,
    factory: { id: input.entry.id, name: input.entry.name },
    createdAt: input.createdAt,
    by: "human",
    channel: "cli",
    interactive: false,
    state: input.state,
    pattern: {
      id: p.id,
      key: p.key,
      label: p.label,
      count: p.count,
      taskIds: p.taskIds,
      eventIds: p.eventIds,
      why: p.why ?? "threshold",
      ...rollup,
      signals: p.signals,
    },
    session: {
      worker: "foreman",
      adapter: "claude-code",
      model: "fixture-model",
      maxTurns: 3,
    },
    turns: input.turns,
    cost: input.cost,
    mode: input.mode,
    ...where,
    files: input.files,
    summary: input.summary,
    changes: input.changes,
    bench: input.bench,
  };
  if (input.dismissed) record.dismissed = input.dismissed;
  return record;
}

/**
 * The signals and the three proposals of docs-site. The factory folder is made a git repository
 * first, so the open proposal is what `ofs improve` leaves behind in git: a branch with one commit
 * on the repository's HEAD, and a worktree of it under `$OFS_HOME`. No model is asked anything;
 * the agent's summary and changes are written here.
 */
async function makeImprove(input: ImproveInput): Promise<FixtureImprove> {
  const { env, clock, entry } = input;
  const ids: Record<string, string[]> = {};
  const store = Store.open(
    { name: entry.name, root: entry.path },
    { env, now: clock.now },
  );
  try {
    const add = (
      group: string,
      taskId: string,
      event: NewEvent,
      context: { stage: string; worker: string },
    ) => {
      const [written] = store.append(taskId, [event], {
        runId: rootRunId(taskId),
        ...context,
      });
      if (written) (ids[group] ??= []).push(written.id);
    };
    const reviewOptions = [
      { to: "implement", when: "The review requested changes." },
      { to: "end", when: "The review approved the change." },
    ];
    const edgeRejected = (reason: string) => ({
      type: "edge.rejected" as const,
      payload: {
        scope: "root",
        from: "review",
        attempt: 1,
        reason,
        options: reviewOptions,
      },
    });
    clock.at(-2, 7);
    for (const taskId of input.tasks.candidate)
      add("candidate", taskId, edgeRejected(IMPROVE_SIGNALS.noOption), {
        stage: "review",
        worker: "foreman",
      });
    for (const taskId of input.tasks.underThreshold)
      add("underThreshold", taskId, edgeRejected(IMPROVE_SIGNALS.empty), {
        stage: "review",
        worker: "foreman",
      });
    clock.at(-2, 8);
    for (const taskId of input.tasks.visitLimit) {
      add(
        "visitLimit",
        taskId,
        { type: "visit.limit", payload: { visit: 6, maxVisits: 5 } },
        { stage: "implement", worker: "implementer" },
      );
    }
    clock.at(-2, 9);
    for (const taskId of input.tasks.dismissed) {
      add(
        "dismissed",
        taskId,
        {
          type: "error",
          payload: {
            during: "agent-turn",
            message: `the adapter closed the session before the turn finished; its reply ended in ${MARKUP_SCRIPT}`,
          },
        },
        { stage: "plan", worker: "planner" },
      );
    }
  } finally {
    store.close();
  }

  // The report the runtime itself would build, so every pattern id and key is the real one.
  const home = openReadHome({ env, now: clock.now });
  let patterns: Pattern[];
  try {
    patterns = (await improveReport(home, entry, env)).patterns;
  } finally {
    home.close();
  }
  const holds = (group: string) => (p: Pattern) =>
    !p.rollup && (ids[group] ?? []).every((id) => p.eventIds.includes(id));
  const find = (group: string): Pattern => {
    const found = patterns.find(holds(group));
    if (!found)
      throw new Error(`the improve fixture made no pattern for ${group}`);
    return found;
  };
  const candidate = find("candidate");
  const underThreshold = find("underThreshold");
  const visitLimit = find("visitLimit");
  const dismissedPattern = find("dismissed");
  const rollup = patterns.find((p) => p.rollup?.members.includes(candidate.id));
  if (!rollup) throw new Error("the improve fixture made no roll-up");

  const stateDir = factoryPaths(
    { name: entry.name, root: entry.path },
    env,
  ).dir;
  // The factory folder in git, as a person's checkout of it would be.
  git(entry.path, "init", "-q", "-b", "main");
  git(entry.path, "add", ".");
  git(entry.path, "commit", "-q", "-m", "the docs-site factory");
  const base = git(entry.path, "rev-parse", "HEAD");

  // The refused proposal: every turn was refused, so the branch and the worktree are gone and the
  // record keeps no commit.
  const refusedId = `${visitLimit.id}-1`;
  const refusedDir = proposalDir(stateDir, refusedId);
  writeProposal(
    stateDir,
    improveRecord({
      id: refusedId,
      entry,
      pattern: visitLimit,
      createdAt: "2026-03-07T10:15:00.000Z",
      state: "refused",
      mode: "git",
      git: {
        repository: entry.path,
        factoryDir: "",
        branch: `ofs/improve-${refusedId}`,
        base,
        worktree: join(refusedDir, "worktree"),
        proposedFactory: join(refusedDir, "worktree"),
      },
      turns: [
        {
          turn: 1,
          refused: [
            {
              rule: "limit",
              message:
                "stage implement: the effective maxVisits goes from 5 to 8, which raises the limit; a proposal may only lower it",
            },
          ],
        },
        {
          turn: 2,
          refused: [
            {
              rule: "path",
              message:
                "scorers/docs-quality/scorer.md: a proposal may not change a scorer (it is the test of its own work)",
            },
          ],
        },
        {
          turn: 3,
          refused: [
            {
              rule: "check",
              message:
                "stage implement, check page: a proposal may not change a check’s command",
            },
          ],
        },
      ],
      cost: {
        reported: true,
        costUsd: 0.0214,
        inputTokens: 11_800,
        outputTokens: 1340,
        text: "$0.0214",
      },
      files: [],
      summary: "",
      changes: [],
      bench: {
        suites: ["smoke"],
        commands: [],
        note: "refused: no proposal to compare",
      },
    }),
  );

  // The open proposal: a branch with one commit on the base, and its worktree under $OFS_HOME.
  const openId = `${visitLimit.id}-2`;
  const openDir = proposalDir(stateDir, openId);
  const branch = `ofs/improve-${openId}`;
  const worktree = join(openDir, "worktree");
  mkdirSync(openDir, { recursive: true });
  git(entry.path, "worktree", "add", "-q", "-b", branch, worktree, base);
  const yaml = join(worktree, "factory.yaml");
  writeFileSync(
    yaml,
    readFileSync(yaml, "utf8").replace(
      "Check that the page reads well.",
      "Check that the page reads well. Ask for changes once, and list everything you want in that one answer.",
    ),
  );
  const reviewer = join(worktree, "workers", "reviewer", "worker.md");
  writeFileSync(
    reviewer,
    `${readFileSync(reviewer, "utf8")}\nWrite what you want changed as one list, not one finding per round.\n`,
  );
  git(worktree, "add", "-A");
  git(worktree, "commit", "-q", "-m", commitMessage(openId, visitLimit));
  const commit = git(worktree, "rev-parse", "HEAD");
  writeProposal(
    stateDir,
    improveRecord({
      id: openId,
      entry,
      pattern: visitLimit,
      createdAt: "2026-03-07T16:40:00.000Z",
      state: "open",
      mode: "git",
      git: {
        repository: entry.path,
        factoryDir: "",
        branch,
        base,
        commit,
        worktree,
        proposedFactory: worktree,
      },
      turns: [{ turn: 1 }],
      cost: {
        reported: true,
        costUsd: 0.0463,
        inputTokens: 21_400,
        outputTokens: 2180,
        text: "$0.0463",
      },
      files: ["factory.yaml", "workers/reviewer/worker.md"],
      summary: IMPROVE_SUMMARY,
      changes: [
        {
          file: "factory.yaml",
          why: "The review stage keeps both its transitions; its prompt now says to ask for changes once and to list everything it wants in that answer.",
          prevents:
            "A task going round between implement and review until it reaches the visit limit.",
        },
        {
          file: "workers/reviewer/worker.md",
          why: "The reviewer writes what it wants changed as one list, instead of one finding per round.",
          prevents:
            "A second and a third round that each add one more finding.",
        },
      ],
      bench: benchCommands(entry.path, worktree, ["smoke"], openDir),
    }),
  );

  // The dismissed proposal: the factory was not in git when it was made, so it is a patch file;
  // its signals are not counted again.
  const dismissedId = `${dismissedPattern.id}-1`;
  const dismissedDir = proposalDir(stateDir, dismissedId);
  mkdirSync(dismissedDir, { recursive: true });
  const patchFile = join(dismissedDir, "proposal.patch");
  writeFileSync(
    patchFile,
    [
      "diff --git a/workers/planner/worker.md b/workers/planner/worker.md",
      "--- a/workers/planner/worker.md",
      "+++ b/workers/planner/worker.md",
      "@@ -1,4 +1,5 @@",
      " ---",
      " description: Plans changes.",
      " ---",
      " You plan changes.",
      "+Keep the plan to one message, so a dropped session costs one turn and not the whole plan.",
      "",
    ].join("\n"),
  );
  writeProposal(
    stateDir,
    improveRecord({
      id: dismissedId,
      entry,
      pattern: dismissedPattern,
      createdAt: "2026-03-06T09:20:00.000Z",
      state: "dismissed",
      mode: "patch",
      patch: { file: patchFile, copy: join(dismissedDir, "factory") },
      turns: [{ turn: 1 }],
      cost: { reported: false, text: "not reported" },
      files: ["workers/planner/worker.md"],
      summary:
        "The plan stage loses a whole turn when the adapter drops the session. The planner now writes the plan in one message.",
      changes: [
        {
          file: "workers/planner/worker.md",
          why: "The planner writes the plan in one message.",
          prevents: "A dropped session losing the work of several turns.",
        },
      ],
      bench: benchCommands(
        entry.path,
        join(dismissedDir, "factory"),
        ["smoke"],
        dismissedDir,
      ),
      dismissed: {
        at: "2026-03-06T18:05:00.000Z",
        by: "human",
        reason: "applied by hand",
      },
    }),
  );

  return {
    factory: entry.id,
    patterns: {
      candidate: candidate.id,
      rollup: rollup.id,
      underThreshold: underThreshold.id,
      proposed: visitLimit.id,
    },
    proposals: { open: openId, dismissed: dismissedId, refused: refusedId },
  };
}

/** 500 tasks in a third factory, and one task with 5,000 events (agent turns and permission decisions). */
async function makeLarge(
  root: string,
  env: NodeJS.ProcessEnv,
  clock: Clock,
  script: Script,
  manifest: FixtureManifest,
): Promise<NonNullable<FixtureManifest["large"]>> {
  const dir = bulkFactory(join(root, "factories", "bulk-imports"));
  const entry = (await registerFactory(dir, { env })).factory;
  manifest.factories.bulk = { id: entry.id, name: entry.name };
  const runtime = openRuntime({
    env,
    driverFactory: script.driver,
    now: clock.now,
  });
  try {
    clock.at(-2, 6);
    const prepared = await runtime.prepare(entry);
    for (let i = 1; i <= 500; i += 1)
      prepared.executor.createTask(
        `Import batch ${String(i).padStart(3, "0")} of the product catalogue`,
      );
    const big = prepared.executor.createTask(
      "Re-import the whole catalogue (a long task)",
    );
    const store = prepared.store;
    const context = {
      runId: rootRunId(big.id),
      stage: "import",
      worker: "foreman",
      adapter: "claude-code",
      model: "fixture-model",
    };
    let events = store.events(big.id).length;
    for (let i = 0; events < 5000; i += 1) {
      const batch: NewEvent[] = [];
      for (let j = 0; j < 50 && events + batch.length < 5000; j += 1) {
        const n = i * 50 + j;
        if (n % 2 === 0) {
          batch.push({
            type: "turn.completed",
            payload: {
              kind: "stage",
              sessionKey: `${big.id}/foreman`,
              attempt: 1,
              visit: 1,
              prompt: store.putText(
                `Import rows ${n * 100} to ${n * 100 + 99}.`,
              ),
              reply: store.putText(
                `Imported rows ${n * 100} to ${n * 100 + 99}.`,
              ),
              toolCalls: 1,
              usage: { costUsd: 0.0005, inputTokens: 50, outputTokens: 10 },
            },
          });
        } else {
          batch.push({
            type: "permission.decided",
            payload: {
              tool: "shell",
              toolKind: "execute",
              command: `import --batch ${n}`,
              decision: "allowed",
            },
          });
        }
      }
      store.append(big.id, batch, context);
      events += batch.length;
    }
    return {
      bigTask: big.id,
      bulkTasks: 501,
      bigTaskEvents: store.events(big.id).length,
    };
  } finally {
    await runtime.close();
  }
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

async function main(argv: string[]): Promise<number> {
  const args = argv.filter((a) => !a.startsWith("--"));
  const large = argv.includes("--large");
  const [dir] = args;
  if (dir === undefined || args.length !== 1 || argv.includes("--help")) {
    process.stderr.write(
      "usage: make-fixture-home <dir> [--large]\n  <dir> must not exist or be empty; the $OFS_HOME is <dir>/home\n",
    );
    return 2;
  }
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length > 0) {
    process.stderr.write(`error: ${target} is not empty\n`);
    return 2;
  }
  const manifest = await makeFixtureHome(target, { large });
  process.stdout.write(
    `fixture home: ${manifest.home}\n  OFS_HOME=${manifest.home} ofs ui\n`,
  );
  return 0;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(
        `error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
      );
      process.exit(1);
    },
  );
}
