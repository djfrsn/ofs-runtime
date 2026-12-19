/**
 * The review policy through the whole runtime with the fake agent: who the author of a change
 * is, a role this machine does not map, roles on some workers but not on all, and crash safety
 * of a review turn.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { describe, expect, it } from "vitest";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import type { RoleMapping } from "../../src/review/roles.js";
import type { DriverFactory } from "../../src/runtime/runtime.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import {
  IMPLEMENTER_CHAT,
  IMPLEMENTER_SUMMARY,
  logOf,
  registered,
  reviewRules,
  writeReviewFactory,
  writeRoles,
} from "./helpers.js";
import { ANTHROPIC_ONLY, MIXED } from "./machines.js";

const temp = useTemp();

describe("the author", () => {
  it("x-ofs.review.author overrides the author found in the log", async () => {
    const { home, repo } = await registered(temp, MIXED, {
      reviewXofs: { review: { author: "foreman" } },
    });
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    // The foreman has no role: its factory harness (test-model on claude-code). Codex is still another family.
    expect(
      log.find((e) => e.type === "review.assigned")?.payload,
    ).toMatchObject({
      author: "foreman",
      authorAdapter: "claude-code",
      authorModel: "test-model",
      independence: "different-family",
    });
  });

  it("a reviewer that edits a file is never the author of the next review", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const findings = {
      verdict: "changes_requested",
      findings: [
        { file: "src/greet.js", line: 1, severity: "low", description: "x" },
      ],
    };
    const drivers = fakeDrivers(
      reviewRules({
        extra: [
          {
            kind: "stage",
            stage: "review",
            visit: 1,
            attempt: 1,
            reply: {
              result: { status: "done", outputs: findings },
              files: { "notes.txt": "reviewer was here\n" },
            },
          },
          {
            kind: "stage",
            stage: "review",
            visit: 1,
            reply: { result: { status: "done", outputs: findings } },
          },
          {
            kind: "edge",
            stage: "review",
            reply: (t) => ({
              result: {
                edge: t.prompt.includes("(visit 2)") ? 2 : 1,
                reason: "scripted",
              },
            }),
          },
        ],
      }),
    );
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    // The reviewer's edit is undone and its result rejected (285): no review commit.
    expect(
      log.filter((e) => e.type === "turn.changes_undone").map((e) => e.stage),
    ).toEqual(["review"]);
    expect(
      log.filter((e) => e.type === "workspace.committed").map((e) => e.stage),
    ).not.toContain("review");
    expect(
      log
        .filter((e) => e.type === "review.assigned")
        .map((e) => e.payload["author"]),
    ).toEqual(["implementer", "implementer"]);
  });
});

describe("a role with no mapping on this machine", () => {
  it("fails ofs register, naming the role, the worker and the config key", async () => {
    const home = temp("home");
    writeRoles(home, { worker: ANTHROPIC_ONLY["worker"]! });
    const factory = writeReviewFactory(temp("factory"));
    const reg = await cli(["register", factory], { home });
    expect(reg.code).toBe(2);
    expect(reg.err).toContain("roles/unmapped");
    expect(reg.err).toContain("workers/reviewer/worker.md");
    expect(reg.err).toContain("role `reviewer`");
    expect(reg.err).toContain("roles.reviewer");
  });

  it("fails ofs validate when this machine has a config, and not without one", async () => {
    const factory = writeReviewFactory(temp("factory"));
    const bare = await cli(["validate", factory], { home: temp("empty-home") });
    expect(bare.code, bare.out).toBe(0);
    const home = temp("home");
    writeRoles(home, { worker: ANTHROPIC_ONLY["worker"]! });
    const mapped = await cli(["validate", factory, "--json"], { home });
    expect(mapped.code).toBe(1);
    const out: {
      valid: boolean;
      diagnostics: Array<{ code: string; file?: string }>;
    } = JSON.parse(mapped.out);
    expect(out.valid).toBe(false);
    // The test factory's foreman has no role, so the mix is reported next to the unmapped role.
    expect(out.diagnostics).toEqual([
      expect.objectContaining({
        code: "roles/partial",
        severity: "warning",
        file: "factory.yaml",
      }),
      expect.objectContaining({
        code: "roles/unmapped",
        file: "workers/reviewer/worker.md",
      }),
    ]);
    writeRoles(home, {
      ...ANTHROPIC_ONLY,
      reviewer: { adapter: "gemini-x", model: "m" },
    });
    const unknown = await cli(["validate", factory], { home });
    expect(unknown.code).toBe(1);
    expect(unknown.out).toContain("roles/unknown-adapter");
    expect(unknown.out).toContain("roles.reviewer.adapter");
  });

  it("fails ofs doctor and the check before a run when the mapping is removed after registering", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const file = join(home, "config.yaml");
    const config: {
      roles: Record<string, RoleMapping>;
      factories: unknown[];
    } = parse(readFileSync(file, "utf8"));
    // `ofs register` kept the roles it found.
    expect(Object.keys(config.roles)).toEqual([
      "foreman",
      "worker",
      "reviewer",
    ]);
    expect(config.factories).toHaveLength(1);
    delete config.roles["reviewer"];
    writeFileSync(file, stringify(config));

    // `--no-sessions`: the sign-in check would start the real Claude adapter of the mapping.
    const doctor = await cli(["doctor", "--no-sessions"], { home });
    expect(doctor.code).toBe(1);
    expect(doctor.out).toMatch(
      /fail +factory review-test .*cannot run on this machine/,
    );
    expect(doctor.out).toContain("roles/unmapped");
    // A factory that cannot run here still says which workers run on its own adapter and model.
    expect(doctor.out).toContain("warning roles/partial");
    expect(doctor.out).toContain("foreman on claude-code/test-model");

    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "x"], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code).toBe(2);
    expect(run.err).toContain("roles/unmapped");
    expect(run.err).toContain("warning roles/partial");
    expect(drivers.calls()).toEqual([]);
  });
});

describe("roles on some workers but not on all", () => {
  it("ofs doctor names the workers left on the factory harness, and is silent when every worker has a role", async () => {
    // The default test factory gives the implementer and the reviewer a role, the foreman none.
    const { home } = await registered(temp, ANTHROPIC_ONLY);
    const doctor = await cli(["doctor", "--no-sessions"], { home });
    expect(doctor.out).toMatch(
      /ok {4}factory review-test \(review-test-[0-9a-f]{8}\): valid \(1 warning\)/,
    );
    expect(doctor.out).toContain(
      "factory.yaml:/workerDefaults warning roles/partial",
    );
    expect(doctor.out).toContain("foreman on claude-code/test-model");

    const all = await registered(temp, ANTHROPIC_ONLY, {
      foremanRole: "foreman",
    });
    const clean = await cli(["doctor", "--no-sessions"], {
      home: all.home,
    });
    expect(clean.out).not.toContain("roles/partial");
    expect(clean.out).toMatch(
      /ok {4}factory review-test \(review-test-[0-9a-f]{8}\): valid\n/,
    );
  });
});

describe("crash safety", () => {
  it("a review turn issued again after a crash goes to the same reviewer, and the assignment is logged once", async () => {
    const { home, repo } = await registered(temp, MIXED);
    const agents: FakeAgent[] = [];
    let crashed = false;
    const factory: DriverFactory = (ctx) => {
      const agent = new FakeAgent(scriptTable(reviewRules()), {
        sessions: ctx.sessions,
        // The first review turn of the first process dies.
        crashOnCalls: crashed ? [] : [2],
      });
      crashed = true;
      agents.push(agent);
      return agent;
    };
    const runtime = { leaseTtlMs: 30 };
    const first = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: factory,
      runtime,
    });
    expect(first.code).not.toBe(0);
    const taskId = taskIdFrom(first.out + first.err);
    // The crashed runner kept its lease (as a killed process would); let it expire.
    await new Promise((r) => setTimeout(r, 100));
    const resumed = await cli(["resume", taskId], {
      home,
      driverFactory: factory,
      runtime,
    });
    expect(resumed.code, resumed.err).toBe(0);
    const reviews = agents
      .flatMap((a) => a.calls)
      .filter((c) => c.kind === "stage" && c.meta.stage === "review");
    expect(
      reviews.map((c) => [
        c.worker.harness.type,
        c.worker.harness.model,
        c.sessionKey,
      ]),
    ).toEqual([
      ["codex", "gpt-6.1-sol", `${taskId}:reviewer:review@1`],
      ["codex", "gpt-6.1-sol", `${taskId}:reviewer:review@1`],
    ]);
    expect(reviews[0]?.prompt).toBe(reviews[1]?.prompt);
    // A new process cannot resume the session: whatever it replays holds nothing of the author's work.
    for (const r of reviews) {
      for (const text of [r.prompt, r.replayContext ?? ""]) {
        expect(text).not.toContain(IMPLEMENTER_SUMMARY);
        expect(text).not.toContain(IMPLEMENTER_CHAT);
        expect(text).not.toContain("## Context");
      }
    }
    const log = await logOf(home, taskId);
    expect(log.filter((e) => e.type === "review.assigned")).toHaveLength(1);
    expect(log.some((e) => e.type === "task.completed")).toBe(true);
  });
});
