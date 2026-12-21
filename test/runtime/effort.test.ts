/**
 * `ofs run --effort`: the reasoning level one task runs at, per role. End to end with the fake
 * agent over the review factory of `test/review/helpers.ts` (roles, a reviewer and a foreman
 * without a role); no model is involved. The levels here are words the scripted agent never
 * checks: what is asserted is the level each turn's worker carries.
 */
import { describe, expect, it } from "vitest";
import { parseEffort } from "../../src/exec/effort.js";
import { reply } from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import { logOf, registered, reviewRules } from "../review/helpers.js";
import { ANTHROPIC_ONLY, type Roles } from "../review/machines.js";
import { cli, fakeDrivers, parseJson, taskIdFrom, useTemp } from "./helpers.js";
import { z } from "zod";

const temp = useTemp();

/** The distinct reasoning levels that worker's turns ran at, in order of first use. */
function levels(calls: TurnRequest[], worker: string): Array<string | null> {
  const seen: Array<string | null> = [];
  for (const call of calls) {
    if (call.worker.id !== worker) continue;
    const level = call.worker.harness.reasoningLevel ?? null;
    if (!seen.includes(level)) seen.push(level);
  }
  return seen;
}

/** Runs one task of the review factory with these roles and `ofs run` options. */
async function runTask(
  roles: Roles,
  args: string[],
  spec: Parameters<typeof registered>[2] = {},
): Promise<{ home: string; taskId: string; calls: TurnRequest[] }> {
  const { home, repo } = await registered(temp, roles, spec);
  const drivers = fakeDrivers(reviewRules());
  const run = await cli(["run", "Add a greet function.", ...args], {
    home,
    cwd: repo,
    driverFactory: drivers.factory,
  });
  expect(run.code, run.err).toBe(0);
  return { home, taskId: taskIdFrom(run.out), calls: drivers.calls() };
}

/** The roles of `ANTHROPIC_ONLY` with a `reasoningLevel` on some of them. */
function withLevels(levelsByRole: Record<string, string>): Roles {
  const out: Roles = {};
  for (const [role, mapping] of Object.entries(ANTHROPIC_ONLY)) {
    const level = levelsByRole[role];
    out[role] =
      level === undefined ? mapping : { ...mapping, reasoningLevel: level };
  }
  return out;
}

describe("ofs run --effort", () => {
  it("the plain form reaches the implementer only; the reviewer and the roleless foreman keep theirs", async () => {
    const { home, taskId, calls } = await runTask(
      withLevels({ reviewer: "low" }),
      ["--effort", "high"],
    );
    expect(levels(calls, "implementer")).toEqual(["high"]);
    expect(levels(calls, "reviewer")).toEqual(["low"]);
    // The foreman declares no role in this factory, so no role of the task names it.
    expect(levels(calls, "foreman")).toEqual([null]);

    // What the task asked for is on its record, its log and the JSON forms.
    const shown = await cli(["show", taskId, "--json"], { home });
    expect(
      parseJson(
        z.looseObject({ effort: z.record(z.string(), z.string()) }),
        shown.out,
      ).effort,
    ).toEqual({ worker: "high" });
    const text = await cli(["show", taskId], { home });
    expect(text.out).toContain("effort: worker=high");
    const log = await cli(["log", taskId], { home });
    expect(log.out).toContain("task created:");
    expect(log.out).toContain("(effort worker=high)");
    expect(
      (await logOf(home, taskId)).find((e) => e.type === "task.created")
        ?.payload["effort"],
    ).toEqual({ worker: "high" });
    // The level is in the log only: no cached row holds it, so the rebuild still agrees.
    const verified = await cli(["verify", taskId], { home });
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("names another role, and may be given several times", async () => {
    const { calls } = await runTask(withLevels({ reviewer: "low" }), [
      "--effort",
      "reviewer=high",
      "--effort",
      "medium",
    ]);
    expect(levels(calls, "reviewer")).toEqual(["high"]);
    expect(levels(calls, "implementer")).toEqual(["medium"]);
  });

  it("holds for every stage, session and visit of the task", async () => {
    const { calls } = await runTask(
      ANTHROPIC_ONLY,
      ["--effort", "foreman=high"],
      {
        foremanRole: "foreman",
      },
    );
    // Every turn of the foreman: the edge choices of the scope, in both of its sessions.
    expect(levels(calls, "foreman")).toEqual(["high"]);
    expect(
      calls.filter((c) => c.worker.id === "foreman").length,
    ).toBeGreaterThan(0);
  });
});

describe("the precedence of a reasoning level", () => {
  const FACTORY_LEVEL = {
    workerDefaults: {
      harness: {
        type: "claude-code",
        model: "test-model",
        reasoningLevel: "medium",
      },
    },
  };

  it("1. the task's level for the role wins over the role's configured level", async () => {
    const { calls } = await runTask(withLevels({ worker: "low" }), [
      "--effort",
      "high",
    ]);
    expect(levels(calls, "implementer")).toEqual(["high"]);
  });

  it("2. the role's configured level wins over the worker's own", async () => {
    const { calls } = await runTask(
      withLevels({ worker: "low" }),
      [],
      FACTORY_LEVEL,
    );
    expect(levels(calls, "implementer")).toEqual(["low"]);
  });

  it("3. the worker's own level stands when neither names one", async () => {
    const { calls } = await runTask(ANTHROPIC_ONLY, [], FACTORY_LEVEL);
    expect(levels(calls, "implementer")).toEqual(["medium"]);
  });

  it("4. no level at all: the agent's own default", async () => {
    const { calls } = await runTask(ANTHROPIC_ONLY, []);
    expect(levels(calls, "implementer")).toEqual([null]);
  });
});

describe("a level the person gave wrongly", () => {
  it("is refused by `ofs run`, before the task exists", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const drivers = fakeDrivers(reviewRules());
    for (const [value, message] of [
      ["", "is not a plain word"],
      ["worker=", "is not a plain word"],
      ["very high", "is not a plain word"],
      ["=high", "is not a role name"],
      ["code reviewer=high", "is not a role name"],
    ]) {
      const run = await cli(
        ["run", "Add a greet function.", "--effort", String(value)],
        { home, cwd: repo, driverFactory: drivers.factory },
      );
      expect(run.code, `--effort ${JSON.stringify(value)}`).toBe(2);
      expect(run.err).toContain("error: --effort");
      expect(run.err).toContain(String(message));
    }
    const twice = await cli(
      [
        "run",
        "Add a greet function.",
        "--effort",
        "high",
        "--effort",
        "worker=low",
      ],
      { home, cwd: repo, driverFactory: drivers.factory },
    );
    expect(twice.code).toBe(2);
    expect(twice.err).toContain("role `worker` is given twice");
    const tasks = await cli(["tasks", "--json"], { home });
    expect(parseJson(z.array(z.looseObject({})), tasks.out)).toEqual([]);
  });

  it("the parser takes the forms `ofs run` and `start_task` share", () => {
    expect(parseEffort(["high"])).toEqual({ effort: { worker: "high" } });
    expect(parseEffort(["reviewer=low", "high"])).toEqual({
      effort: { reviewer: "low", worker: "high" },
    });
    expect(parseEffort([])).toEqual({ effort: {} });
    expect(parseEffort(["x".repeat(33)])).toMatchObject({
      problem: expect.stringContaining("is not a plain word"),
    });
  });
});

describe("the level holds past one run", () => {
  it("through a resumed task and a retried one", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    // The implementer's first visit answers with no result block: the stage is re-asked until
    // the attempts run out and the task fails, which gives a task to retry.
    const drivers = fakeDrivers([
      { kind: "stage", stage: "implement", reply: { raw: "no block here" } },
      ...reviewRules(),
    ]);
    const options = { home, cwd: repo, driverFactory: drivers.factory };
    const queued = await cli(
      ["run", "Add a greet function.", "--effort", "high", "--detach"],
      options,
    );
    expect(queued.code, queued.err).toBe(0);
    const taskId = taskIdFrom(queued.out);
    // A detached task opened no session at all: every turn below is from `resume` and `retry`.
    expect(drivers.calls()).toEqual([]);
    const resumed = await cli(["resume", taskId], options);
    expect(resumed.code).toBe(1);
    const afterResume = drivers.calls().length;
    expect(afterResume).toBeGreaterThan(0);
    expect(levels(drivers.calls(), "implementer")).toEqual(["high"]);

    const retried = await cli(["retry", taskId], options);
    expect(retried.code).toBe(1);
    expect(drivers.calls().length).toBeGreaterThan(afterResume);
    expect(levels(drivers.calls().slice(afterResume), "implementer")).toEqual([
      "high",
    ]);
  });

  it("a task started on top of another does not inherit it", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const drivers = fakeDrivers(reviewRules());
    const options = { home, cwd: repo, driverFactory: drivers.factory };
    const parent = await cli(
      ["run", "Add a greet function.", "--effort", "high"],
      options,
    );
    expect(parent.code, parent.err).toBe(0);
    const parentId = taskIdFrom(parent.out);
    const before = drivers.calls().length;
    const child = await cli(
      ["run", "Greet by surname too.", "--onto", parentId],
      options,
    );
    expect(child.code, child.err).toBe(0);
    const childId = taskIdFrom(child.out);
    expect(levels(drivers.calls().slice(before), "implementer")).toEqual([
      null,
    ]);
    const shown = await cli(["show", childId, "--json"], { home });
    expect(
      parseJson(
        z.looseObject({
          effort: z.record(z.string(), z.string()).optional(),
        }),
        shown.out,
      ).effort,
    ).toBeUndefined();
    const parentShown = await cli(["show", parentId], { home });
    expect(parentShown.out).toContain("effort: worker=high");
  });
});

describe("a task that names an effort for the reviewer", () => {
  it("wins over the escalation model's level at high risk", async () => {
    const roles = {
      ...ANTHROPIC_ONLY,
      reviewer: {
        adapter: "claude-code",
        model: "sonnet",
        reasoningLevel: "low",
        escalation: { model: "claude-fable-5", reasoningLevel: "low" },
      },
    } satisfies Roles;
    const { home, repo } = await registered(temp, roles, {
      risk: { default: "high" },
    });
    const drivers = fakeDrivers(
      reviewRules({
        extra: [
          {
            kind: "stage",
            stage: "implement",
            reply: reply.done(
              { summary: "done" },
              { files: { "src/greet.js": "export const greet = () => 1;\n" } },
            ),
          },
        ],
      }),
    );
    const run = await cli(
      ["run", "Add a greet function.", "--effort", "reviewer=high"],
      { home, cwd: repo, driverFactory: drivers.factory },
    );
    expect(run.code, run.err).toBe(0);
    // The escalation model still reviews; the level is the one the task asked for.
    const assigned = (await logOf(home, taskIdFrom(run.out))).find(
      (e) => e.type === "review.assigned",
    );
    expect(assigned?.payload["model"]).toBe("claude-fable-5");
    expect(assigned?.payload["escalated"]).toBe(true);
    const reviewerTurns = drivers
      .calls()
      .filter((c) => c.worker.id === "reviewer");
    expect(reviewerTurns.map((c) => c.worker.harness.model)).toEqual([
      "claude-fable-5",
    ]);
    expect(levels(drivers.calls(), "reviewer")).toEqual(["high"]);
  });
});
