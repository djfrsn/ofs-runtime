/**
 * One realistic event of each type the page knows (payloads as the fixture home's), and the words
 * its body must say. Test data for `bodies.test.tsx`.
 */
import { REPLY_REF } from "./test-data.ts";

/** One realistic event of each type the page knows, and words its body must say. */
export const KNOWN: ReadonlyArray<
  readonly [string, unknown, readonly string[]]
> = [
  [
    "task.created",
    { request: "Add a field", entryStage: "plan", risk: "low" },
    ["Task created at stage plan · declared risk low", "Add a field"],
  ],
  ["task.completed", {}, ["Task completed"]],
  [
    "task.failed",
    { step: "checks", reason: "gave up after 3 attempts" },
    ["Task failed in checks", "gave up after 3 attempts"],
  ],
  [
    "visit.limit",
    { visit: 6, maxVisits: 5 },
    ["Visit limit: plan would be visit 6 of 5"],
  ],
  [
    "error",
    { during: "agent-turn", message: "closed early" },
    ["Error during agent-turn", "closed early"],
  ],
  [
    "stage.started",
    {
      visit: 2,
      kind: "leaf",
      mode: "child",
      session: "fresh",
      baseCommit: "65e7b5e78d151eaefe42",
    },
    [
      "Stage plan entered · visit 2 · leaf · child run · fresh session · base 65e7b5e78d",
    ],
  ],
  [
    "stage.ended",
    { visit: 1, headCommit: "678e17a5fc175752" },
    ["Stage plan ended · visit 1 · head 678e17a5fc"],
  ],
  ["scope.entered", { scope: "root" }, ["Scope root entered"]],
  ["scope.left", { scope: "root" }, ["Scope root reached its end"]],
  [
    "session.started",
    { sessionKey: "t-1:planner", replayed: true },
    [
      "Session started (the conversation was replayed into a new session) t-1:planner",
    ],
  ],
  [
    "session.resumed",
    { sessionKey: "t-1:planner" },
    ["Session resumed t-1:planner"],
  ],
  [
    "step.committed",
    { step: "edge", status: "running" },
    ["Step committed: edge → running"],
  ],
  [
    "runner.started",
    { takeover: { previousRunner: "r-1" } },
    ["Runner started (took over a stale lease)"],
  ],
  [
    "runner.stopped",
    { status: "waiting_gate" },
    ["Runner stopped · waiting_gate"],
  ],
  ["visit.counted", { visit: 1, maxVisits: 5 }, ["Visit 1 of 5 to plan"]],
  [
    "work.stopped",
    { during: "turn", reason: "cancelled" },
    ["Stopped during turn · the task was cancelled"],
  ],
  [
    "work.stopped",
    { during: "turn", reason: "quit" },
    ["Stopped during turn · the runtime was told to quit"],
  ],
  [
    "task.cancelled",
    { by: "dana", channel: "cli", interactive: true, reason: "Superseded" },
    [
      "Task cancelled",
      "person",
      "Superseded",
      "by dana via cli, in an interactive terminal",
    ],
  ],
  [
    "task.retried",
    {
      by: "human",
      channel: "cli",
      interactive: false,
      previousFailure: "x",
      note: "try again",
    },
    ["Task retried", "not a person", "It had failed: x", "try again"],
  ],
  [
    "task.override",
    { by: "dana", channel: "cli", text: "skip it", change: { stage: "end" } },
    [
      "Task overridden by hand",
      "skip it",
      '"stage": "end"',
      "whether a person typed it is not recorded",
    ],
  ],
  [
    "gate.answered",
    {
      gate: "ship",
      choice: "approve",
      text: "Looks right",
      by: "ci-runner",
      channel: "ci",
    },
    ["Gate ship answered", "Answer", "approve", "Looks right", "not a person"],
  ],
  [
    "gate.answer_rejected",
    { gate: "ship", reason: "not a permitted answer" },
    ["Answer to gate ship refused (not a permitted answer)", "(no words)"],
  ],
  [
    "turn.started",
    { kind: "gate", gate: "ship", attempt: 1 },
    [
      "Agent turn asked · decides gate ship · attempt 1",
      "planner · claude-code / fixture-model · the reply is logged when the turn returns",
    ],
  ],
  [
    "turn.completed",
    {
      kind: "edge",
      attempt: 2,
      afterGate: "ship",
      toolCalls: 3,
      usage: { inputTokens: 1800, outputTokens: 140, costUsd: 0.0124 },
      reply: REPLY_REF,
      prompt: { ...REPLY_REF, size: 440 },
    },
    [
      "Agent turn · picks an edge · attempt 2 · after gate ship",
      "3 tool calls · 1.8k in / 140 out · $0.01",
      "Show prompt (440 B)",
      "Show reply (2.0 KB)",
    ],
  ],
  [
    "permission.decided",
    { decision: "denied", toolKind: "execute", command: "rm -rf build" },
    ["Permission denied · execute", "rm -rf build"],
  ],
  [
    "check.ran",
    {
      name: "lint",
      checkedCommit: "1234567890abcdef",
      passed: false,
      timedOut: true,
      exitCode: null,
      durationMs: 65_000,
      attempt: 2,
      command: "npm run lint",
      output: REPLY_REF,
    },
    [
      "Check lint timed out · no exit code · 1m · attempt 2 · commit 1234567890ab",
      "npm run lint",
      "Show output (2.0 KB)",
    ],
  ],
  [
    "bench.check.ran",
    {
      name: "unit",
      passed: true,
      exitCode: 0,
      durationMs: 10,
      command: "npm test",
    },
    ["Benchmark check unit passed · exit code 0 · 0s"],
  ],
  [
    "output.accepted",
    { attempt: 1, outputs: { plan: "Change the template" } },
    [
      "Outputs accepted · attempt 1",
      "Outputs",
      '"plan": "Change the template"',
    ],
  ],
  [
    "output.rejected",
    { attempt: 1, reason: "check failed" },
    ["Output rejected · attempt 1", "check failed"],
  ],
  [
    "edge.chosen",
    {
      from: "review",
      to: "implement",
      how: "model",
      choice: 1,
      kickback: true,
      afterGates: ["ship"],
      reason: "The estimate must use the warehouse zone",
      options: [
        { to: "implement", when: "changes requested" },
        { to: "end", when: "approved" },
      ],
    },
    [
      "Edge review → implement · by planner: option 1 of 2",
      "Kickback: a person's answer (ship) sent the work back to a stage already visited",
      "The estimate must use the warehouse zone",
      "→ implement when: changes requested",
      "chosen",
    ],
  ],
  [
    "edge.rejected",
    { attempt: 1, reason: "no such option", options: [{ to: "end" }] },
    ["Edge answer rejected · attempt 1", "no such option", "→ end"],
  ],
  [
    "gate.evaluated",
    {
      gate: "ship",
      open: false,
      how: "openIf",
      command: "test -f x",
      exitCode: 1,
      reason: "no file",
    },
    ["Gate ship stays closed · openIf test -f x exited 1", "no file"],
  ],
  [
    "gate.rejected",
    { gate: "ship", attempt: 2, reason: "unclear" },
    ["Gate decision rejected · ship · attempt 2", "unclear"],
  ],
  [
    "gate.opened",
    {
      gateId: "g-1",
      gate: "ship",
      mode: "requested",
      prompt: "Ship it?\nPlan: c1, c2",
      question: "Which database?",
      answers: [],
      expectedOutputs: "a database name",
      presented: "<b>presented</b>",
    },
    [
      "Gate ship opened · asked for by the stage · g-1",
      "Ship it?",
      "Plan: c1, c2",
      "The worker asks: Which database?",
      "Free-text answer:a database name",
      "What was presented",
      "Open now. Only a person answers, in their own terminal:",
      "ofs answer g-1 approve",
    ],
  ],
  [
    "gate.resumed",
    { gate: "ship" },
    ["Gate ship answered; the task continues"],
  ],
  [
    "workspace.prepared",
    {
      baseCommit: "65e7b5e78d151eaefe428886",
      from: "prepare",
      repos: [
        {
          repository: "example-org/storefront",
          dir: "storefront",
          branch: "ofs/t-1",
          baseCommit: "65e7b5e78d151eaefe428886",
        },
      ],
    },
    ["Workspace prepared", "example-org/storefront from base 65e7b5e78d"],
  ],
  [
    "workspace.prepared",
    { baseCommit: null, from: "stage.started", repos: [] },
    [
      "Workspace prepared as a plain folder (base taken from the first stage start)",
    ],
  ],
  [
    "workspace.committed",
    {
      repository: "example-org/storefront",
      commit: "678e17a5fc175752",
      paths: ["a.txt", "b.txt"],
      pathCount: 60,
    },
    [
      "Committed 60 files in example-org/storefront as 678e17a5fc",
      "a.txt",
      "58 more not listed in the log",
    ],
  ],
  [
    "document.attached",
    {
      name: "design.html",
      title: "Gift message field",
      kind: "html",
      size: 412,
      version: 2,
      sha256: "a".repeat(64),
      by: { kind: "stage", stage: "plan", visit: 1 },
    },
    [
      "Document design.html attached",
      "version 2 · html · 412 B · by stage plan, visit 1",
      "Gift message field",
    ],
  ],
  [
    "document.attached",
    {
      name: "notes.md",
      title: "Open questions",
      kind: "markdown",
      size: 96,
      version: 1,
      by: { kind: "person" },
    },
    ["Document notes.md attached", "by a person", "Open questions"],
  ],
  [
    "document.not_found",
    { visit: 1, paths: ["design.html", "docs/notes.md"] },
    [
      "2 declared documents not written by this stage",
      "x-ofs.documents · not an error",
      "docs/notes.md",
    ],
  ],
  [
    "score.recorded",
    {
      scorer: "Clarity",
      label: "clear",
      score: 1,
      passingScore: 0.5,
      passed: true,
      validated: false,
      target: { kind: "worker", name: "implementer" },
      reason: "short",
    },
    [
      "Score Clarity: clear · 1 (passing ≥ 0.5) · pass · on worker implementer",
      "unvalidated",
      "short",
    ],
  ],
  [
    "score.rejected",
    { scorer: "Clarity", attempt: 1, reason: "no JSON" },
    ["Judge answer rejected for Clarity · attempt 1"],
  ],
  [
    "score.failed",
    { scorer: "Clarity", reason: "gave up" },
    ["No score from Clarity", "gave up"],
  ],
  [
    "bench.trial.ended",
    {
      configuration: "fast",
      task: "t-x",
      trial: 2,
      outcome: "passed",
      reason: "ok",
    },
    ["Benchmark trial fast / t-x #2: passed", "ok"],
  ],
  [
    "risk.computed",
    {
      tier: "medium",
      mechanicalTier: "medium",
      declaredTier: null,
      modelTier: "high",
      reasons: ["no rule matched"],
    },
    [
      "Risk tier medium · mechanical medium · declared none · from outputs high",
      "no rule matched",
    ],
  ],
  [
    "review.assigned",
    {
      adapter: "codex",
      model: "fixture-reviewer",
      role: "reviewer",
      independence: "different-family",
      author: "implementer",
      authorAdapter: "claude-code",
      authorModel: "fixture-author",
      escalated: true,
      escalationMissing: true,
    },
    [
      "Reviewer codex / fixture-reviewer · role reviewer",
      "different-family",
      "Author implementer on claude-code / fixture-author · escalated for high risk · no escalation model is set on this machine",
    ],
  ],
  [
    "review.skipped",
    { tier: "low", reason: "low risk" },
    ["Review skipped · risk low", "low risk"],
  ],
  [
    "proof.plan.recorded",
    {
      gate: "approve-plan",
      commands: ["sh test.sh"],
      plan: {
        criteria: [
          { id: "c1", text: "Names the limit", proof: { type: "test" } },
        ],
      },
    },
    [
      "Proof plan recorded · 1 criterion · approved at gate approve-plan",
      "c1 Names the limit · test",
      "Commands the runtime will run",
    ],
  ],
  [
    "proof.plan.approved",
    { gate: "approve-plan", choice: "approve", by: "human" },
    ["Proof plan approved · gate approve-plan · approve by human"],
  ],
  [
    "proof.agent_evidence.ignored",
    { keys: ["x-proof", "y"] },
    ["Evidence written by the agent was ignored", "x-proof, y"],
  ],
  [
    "proof.evidence.collected",
    {
      criterion: "c1",
      status: "not_proven",
      type: "test",
      text: "Names the limit",
      reason: "fails on base",
      runs: [
        {
          label: "head",
          command: "sh t.sh",
          exitCode: 0,
          durationMs: 1200,
          output: REPLY_REF,
        },
        { label: "base", exitCode: null, timedOut: true },
      ],
      files: [{ path: "shot.png", mediaType: "image/png", size: 300 }],
    },
    [
      "Criterion c1: not proven · test",
      "Names the limit",
      "fails on base",
      "head",
      "sh t.sh",
      "exit 0 · 1s",
      "no exit code, timed out",
      "shot.png (image/png, 300 bytes)",
    ],
  ],
  [
    "proof.tamper.flagged",
    { file: "tests/a.test.ts", change: "deleted", criterion: "c1" },
    ["Tamper flag: test file tests/a.test.ts deleted · criterion c1"],
  ],
];
