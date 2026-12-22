/**
 * Each proof type, proven by the runtime in clean checkouts: pass and fail.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AGENT_SESSION_MARKER } from "../../src/harness/env.js";
import { HUMAN_NON_INTERACTIVE } from "../../src/cli/human-terminal.js";
import { readBlob } from "../../src/proof/blobs.js";
import { proofSummary } from "../../src/proof/summary.js";
import type { JsonObject } from "../../src/model/types.js";
import {
  BASE_FILES,
  evidenceById,
  gitIn,
  ofType,
  proofTaskSetup,
  runTask,
  useProofTemp,
} from "./helpers.js";

const t = useProofTemp();

const setup = proofTaskSetup(t);

const crit = (
  id: string,
  proof: JsonObject | null,
  text = `criterion ${id}`,
): JsonObject => ({ id, text, proof });

describe("command proofs", () => {
  it("runs marked as an agent session, without the non-interactive human override", async () => {
    // The suite runs with it unset (test/helpers/no-agent-markers.ts); this test sets it itself,
    // so that the proof command proving it absent proves the runtime removed it.
    process.env[HUMAN_NON_INTERACTIVE] = "1";
    try {
      const h = setup({
        criteria: [
          crit("c1", {
            type: "command",
            // The plan check refuses a command that names the variable in full (242).
            // node, so that sh and cmd.exe (Windows) run it alike.
            run: `node -e "const named = Object.keys(process.env).some((k) => k.endsWith('HUMAN_NON_INTERACTIVE')); process.exit(process.env.${AGENT_SESSION_MARKER} === '1' && named === false ? 0 : 1)"`,
          }),
        ],
      });
      const { events } = await runTask(h);
      expect(evidenceById(events).get("c1")?.status).toBe("passed");
    } finally {
      delete process.env[HUMAN_NON_INTERACTIVE];
    }
  });

  it("does not see the model credentials of the agents", async () => {
    const keys = [
      "CLAUDE_CODE_OAUTH_TOKEN",
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
      "OPENAI_API_KEY",
    ];
    for (const k of keys) vi.stubEnv(k, "placeholder-not-a-credential");
    try {
      // node, so that sh and cmd.exe (Windows) run it alike.
      const unset = keys.map((k) => `(process.env.${k} || '') === ''`);
      const run = `node -e "process.exit(${unset.join(" && ")} ? 0 : 1)"`;
      const h = setup({ criteria: [crit("c1", { type: "command", run })] });
      const { events } = await runTask(h);
      expect(evidenceById(events).get("c1")?.status).toBe("passed");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("passes when the command exits 0 on the head commit", async () => {
    const h = setup({
      criteria: [crit("c1", { type: "command", run: "grep -q 2 value.txt" })],
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events).get("c1");
    expect(ev).toMatchObject({
      status: "passed",
      type: "command",
      repository: "example-org/app",
    });
    expect(ev?.runs.map((r) => [r.label, r.exitCode])).toEqual([["head", 0]]);
    // Tied to the commit the runtime made.
    const committed = ofType(events, "workspace.committed")[0];
    expect(ev?.headCommit).toBe(committed?.payload.commit);
    expect(ev?.runs[0]?.commit).toBe(committed?.payload.commit);
    expect(ev?.baseCommit).toBe(gitIn(h.repo, "rev-parse", "main"));
    // Order: accepted, committed, evidence, ended.
    const types = events
      .filter((e) => e.stage === "implement")
      .map((e) => e.type);
    expect(types.slice(types.indexOf("output.accepted"))).toEqual([
      "output.accepted",
      "workspace.committed",
      "proof.evidence.collected",
      "stage.ended",
      "edge.chosen",
    ]);
    expect(proofSummary(events).allProven).toBe(true);
  });

  it("fails the stage attempt when the command fails, with feedback, then fails the task", async () => {
    const h = setup(
      {
        criteria: [crit("c1", { type: "command", run: "grep -q 3 value.txt" })],
      },
      { implementX: { maxAttempts: 1 } },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toContain("could not prove criterion c1");
    const rejected = ofType(events, "output.rejected").filter(
      (e) => e.stage === "implement",
    );
    expect(rejected).toHaveLength(2);
    // The second turn got the reason as feedback.
    const implementTurns = h.agent.calls.filter(
      (c) => c.meta.stage === "implement",
    );
    expect(implementTurns).toHaveLength(2);
    expect(implementTurns[1]?.prompt).toContain("criterion c1 (command)");
    expect(
      ofType(events, "output.accepted").filter((e) => e.stage === "implement"),
    ).toEqual([]);
    expect(evidenceById(events).get("c1")?.status).toBe("failed");
  });
});

describe("test proofs (red/green)", () => {
  const plan = {
    criteria: [
      crit("c1", {
        type: "test",
        run: "sh tests/value.test.sh",
        files: ["tests/value.test.sh"],
      }),
    ],
  };

  it("passes when the test fails on base (with the new test laid over it) and passes on head", async () => {
    const h = setup(plan);
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.status).toBe("passed");
    expect(ev?.runs.map((r) => [r.label, r.exitCode === 0])).toEqual([
      ["base", false],
      ["head", true],
    ]);
    expect(ev?.runs[0]?.commit).toBe(ev?.baseCommit);
    expect(ofType(events, "proof.tamper.flagged")).toEqual([]);
  });

  it("rejects a test that passes on the base commit", async () => {
    const h = setup(
      {
        criteria: [
          crit("c1", {
            type: "test",
            run: "sh tests/always.test.sh",
            files: ["tests/always.test.sh"],
          }),
        ],
      },
      { files: { "value.txt": "2\n", "tests/always.test.sh": "true\n" } },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status).toBe("failed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.status).toBe("failed");
    expect(ev?.reason).toContain("passes on the base commit");
  });

  it("fails when the test fails on the head commit", async () => {
    const h = setup(plan, {
      files: {
        "value.txt": "3\n",
        "tests/value.test.sh": 'test "$(cat value.txt)" = "2"\n',
      },
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status).toBe("failed");
    expect(evidenceById(events).get("c1")?.reason).toContain(
      "fails on the head commit",
    );
  });

  it("fails when a named test file is not in the head commit", async () => {
    const h = setup({
      criteria: [
        crit("c1", {
          type: "test",
          run: "sh tests/missing.sh",
          files: ["tests/missing.sh"],
        }),
      ],
    });
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.reason).toContain(
      "tests/missing.sh is not in the head commit",
    );
  });
});

const SHOT_SCRIPT = [
  'test -n "$OFS_EVIDENCE_DIR" || exit 3',
  'test -n "$OFS_VIEWPORT_WIDTH" || exit 4',
  'printf "PNG %sx%s" "$OFS_VIEWPORT_WIDTH" "$OFS_VIEWPORT_HEIGHT" > "$OFS_EVIDENCE_DIR/home.png"',
  "",
].join("\n");

describe("screenshot proofs", () => {
  const plan = {
    criteria: [
      crit("c1", {
        type: "screenshot",
        run: "sh scripts/shot.sh",
        viewports: [
          { width: 1280, height: 720 },
          { width: 390, height: 844 },
        ],
        files: ["home.png"],
      }),
    ],
  };

  it("runs the script once per viewport and stores each image by digest", async () => {
    const h = setup(plan, {
      files: { "value.txt": "2\n", "scripts/shot.sh": SHOT_SCRIPT },
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.status).toBe("passed");
    expect(ev?.runs.map((r) => r.label)).toEqual([
      "viewport 1280x720",
      "viewport 390x844",
    ]);
    expect(ev?.files.map((f) => [f.path, f.viewport, f.mediaType])).toEqual([
      ["home.png", { width: 1280, height: 720 }, "image/png"],
      ["home.png", { width: 390, height: 844 }, "image/png"],
    ]);
    const first = ev?.files[0];
    expect(first?.sha256).toBe(
      createHash("sha256").update("PNG 1280x720").digest("hex"),
    );
    expect(readBlob(h.store.paths.dir, first?.blob)?.toString()).toBe(
      "PNG 1280x720",
    );
  });

  it("fails when the script does not write the image", async () => {
    const h = setup(plan, {
      files: { "value.txt": "2\n", "scripts/shot.sh": "exit 0\n" },
    });
    const { events } = await runTask(h);
    const ev = evidenceById(events).get("c1");
    expect(ev?.status).toBe("failed");
    expect(ev?.reason).toBe("home.png was not written at viewport 1280x720");
  });

  it("fails when the assertion (exit code) fails", async () => {
    const h = setup(plan, {
      files: {
        "value.txt": "2\n",
        "scripts/shot.sh": `${SHOT_SCRIPT}exit 1\n`,
      },
    });
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.reason).toContain(
      "exited with code 1 at viewport 1280x720",
    );
  });
});

describe("video proofs", () => {
  const plan = {
    criteria: [
      crit("c1", {
        type: "video",
        run: "sh scripts/record.sh",
        files: ["flow.webm"],
      }),
    ],
  };

  it("stores the recording", async () => {
    const h = setup(plan, {
      files: {
        "value.txt": "2\n",
        "scripts/record.sh": 'printf "WEBM" > "$OFS_EVIDENCE_DIR/flow.webm"\n',
      },
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.runs.map((r) => r.label)).toEqual(["head"]);
    expect(ev?.files).toMatchObject([
      { path: "flow.webm", mediaType: "video/webm", size: 4 },
    ]);
  });

  it("fails without the recording", async () => {
    const h = setup(plan, {
      files: { "value.txt": "2\n", "scripts/record.sh": "true\n" },
    });
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.status).toBe("failed");
  });
});

describe("metric proofs", () => {
  const base = { ...BASE_FILES, "metric.txt": "size in KiB\n10\n" };
  const metric = (extra: JsonObject) => ({
    criteria: [
      crit("c1", {
        type: "metric",
        run: "cat metric.txt",
        direction: "lower",
        ...extra,
      }),
    ],
  });

  it("passes on a bound and a change against base", async () => {
    const h = setup(metric({ bound: 6, minChange: 3 }), {
      base,
      files: { "metric.txt": "size in KiB\n5\n" },
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.metric).toEqual({
      direction: "lower",
      bound: 6,
      minChange: 3,
      head: 5,
      base: 10,
    });
    expect(ev?.runs.map((r) => r.label)).toEqual(["head", "base"]);
  });

  it("fails when the bound is not met", async () => {
    const h = setup(metric({ bound: 4 }), {
      base,
      files: { "metric.txt": "5\n" },
    });
    const { events } = await runTask(h);
    const ev = evidenceById(events).get("c1");
    expect(ev?.status).toBe("failed");
    expect(ev?.reason).toBe("the metric 5 is above the bound 4");
    // The base is measured too, for the record.
    expect(ev?.metric).toEqual({
      direction: "lower",
      bound: 4,
      head: 5,
      base: 10,
    });
    expect(ev?.runs.map((r) => r.label)).toEqual(["head", "base"]);
  });

  it("fails when the change against base is too small", async () => {
    const h = setup(metric({ minChange: 3 }), {
      base,
      files: { "metric.txt": "9\n" },
    });
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.reason).toContain(
      "changed by 1 in the better direction against the base value 10",
    );
  });

  it("records a base that cannot be measured as null when only a bound is set", async () => {
    const h = setup(metric({ bound: 6 }), {
      base: BASE_FILES,
      files: { "metric.txt": "5\n" },
    });
    const { events } = await runTask(h);
    const ev = evidenceById(events).get("c1");
    expect(ev?.status, ev?.reason).toBe("passed");
    expect(ev?.metric).toEqual({
      direction: "lower",
      bound: 6,
      head: 5,
      base: null,
    });
  });

  it("fails when the output does not end with a number", async () => {
    const h = setup(metric({ bound: 4 }), {
      base,
      files: { "metric.txt": "3 KiB\n" },
    });
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.reason).toContain(
      "printed no number",
    );
  });
});

describe("human proofs", () => {
  it("never pass automatically and do not fail the stage", async () => {
    const h = setup({
      criteria: [
        crit("c1", { type: "command", run: "grep -q 2 value.txt" }),
        crit("c2", { type: "human", instructions: "Read the new copy aloud." }),
      ],
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    expect(evidenceById(events).get("c2")).toMatchObject({
      status: "needs_human",
      type: "human",
      runs: [],
      instructions: "Read the new copy aloud.",
    });
    const summary = proofSummary(events);
    expect(summary.allProven).toBe(false);
    expect(summary.notProven.join("\n")).toContain(
      "c2: needs a human (Read the new copy aloud.)",
    );
  });
});

describe("clean checkouts", () => {
  it("never uses the agent working tree and removes every temporary checkout", async () => {
    // An ignored file the agent left in its worktree is not in the commit, so the clean checkout lacks it.
    const h = setup(
      {
        criteria: [
          crit("c1", {
            type: "command",
            run: "test ! -f local.env && grep -q 2 value.txt",
          }),
        ],
      },
      {
        base: { ...BASE_FILES, ".gitignore": "local.env\n" },
        files: { "value.txt": "2\n", "local.env": "only in the agent tree\n" },
      },
    );
    const { outcome, taskId } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    expect(existsSync(join(h.store.paths.dir, "proof", taskId))).toBe(false);
    const worktrees = gitIn(h.repo, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((l) => l.startsWith("worktree "));
    expect(worktrees).toHaveLength(2); // the checkout itself and the task's worktree
  });
});
