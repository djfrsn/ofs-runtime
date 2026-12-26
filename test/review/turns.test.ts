/**
 * Reviewers that are equally independent take turns, and one whose agent is at its usage limit is
 * passed over (docs/review.md, "Reviewers take turns"). Every task is one `ofs run` and one runner
 * that drains, on the test's own clock; the agents refuse their turns while a test says so.
 */
import { describe, expect, it } from "vitest";
import type { TurnRequest } from "../../src/model/types.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import { HarnessError } from "../../src/harness/errors.js";
import { reply } from "../../src/exec/fake-agent.js";
import { BESIDE } from "../helpers/beside.js";
import {
  APPROVED,
  logOf,
  registered,
  reviewResult,
  reviewRules,
  type ReviewFactorySpec,
} from "./helpers.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import type { Roles } from "./machines.js";

const temp = useTemp("file");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const OPUS = { adapter: "claude-code", model: "opus" };
const SONNET = { adapter: "claude-code", model: "sonnet" };
const SOL = { adapter: "codex", model: "gpt-6.1-sol" };
const GEMINI = { adapter: "antigravity", model: "gemini-4-neon" };
const GLM = { adapter: "opencode", model: "zai/glm-6" };

/** Opus writes; the first of `reviewers` is the role's own entry, the others its candidates. */
const rolesOf = (...reviewers: Roles[string][]): Roles => {
  const [own = SOL, ...candidates] = reviewers;
  return {
    worker: OPUS,
    reviewer: candidates.length === 0 ? own : { ...own, candidates },
  };
};

const FINDING = {
  file: "src/greet.js",
  line: 1,
  severity: "high",
  description: "The greeting has no full stop.",
  category: "correctness",
};

async function factoryWith(roles: Roles, spec: ReviewFactorySpec = {}) {
  const { home, repo } = await registered(temp, roles, spec);
  const clock = { now: Date.parse("2026-12-25T09:00:00Z") };
  /** Until when each agent refuses its turns. */
  const limits = new Map<string, number>();
  /** How many more reviews send the change of a task back. */
  const sentBack = new Map<string, number>();
  let onRework: (() => void) | undefined;
  const review = (turn: TurnRequest) => {
    const { type } = turn.worker.harness;
    const until = limits.get(type) ?? 0;
    if (clock.now < until)
      throw new HarnessError("usage-limit", type, "no more turns", {
        limit: new AgentLimit("5-hour limit", until),
      });
    const back = sentBack.get(turn.taskId) ?? 0;
    return reply.done(back > 0 ? reviewResult([FINDING]) : APPROVED);
  };
  const drivers = fakeDrivers(
    reviewRules({
      extra: [
        { kind: "stage", stage: "review", reply: review },
        {
          kind: "edge",
          stage: "review",
          reply: ({ taskId }) => {
            const back = sentBack.get(taskId) ?? 0;
            sentBack.set(taskId, back - 1);
            return reply.edge(back > 0 ? 1 : 2);
          },
        },
        {
          kind: "stage",
          stage: "implement",
          visit: 2,
          reply: () => {
            onRework?.();
            return reply.done(
              { summary: "mended" },
              { files: { "src/risky.js": "export const risky = 1;\n" } },
            );
          },
        },
      ],
    }),
  );
  const options = {
    home,
    driverFactory: drivers.factory,
    env: { GEMINI_API_KEY: "", GOOGLE_API_KEY: "" },
    runtime: { now: () => clock.now, pollMs: 2 },
  };
  const create = async (env: NodeJS.ProcessEnv = {}, back = 0) => {
    const queued = await cli(["run", "Add a greet function.", "--detach"], {
      ...options,
      cwd: repo,
      env: { ...options.env, ...env },
    });
    const id = taskIdFrom(queued.out);
    sentBack.set(id, back);
    return id;
  };
  const drain = async () => {
    const { code, out, err } = await cli(["start", "--drain"], options);
    expect(code, out + err).toBe(0);
    clock.now += MINUTE;
  };
  return {
    clock,
    create,
    drain,
    /** Done while a change that was sent back is mended, so between two reviews of one task. */
    duringRework: (act: () => void) => {
      onRework = act;
    },
    limit: (agent: string, until: number) => limits.set(agent, until),
    /** One task from its start to where it stops; its id. */
    run: async (env: NodeJS.ProcessEnv = {}, back = 0) => {
      const id = await create(env, back);
      await drain();
      return id;
    },
    /** The models that were asked for a review of the task, in order. */
    asked: (id: string) =>
      drivers
        .calls()
        .filter(
          ({ kind, taskId, meta }) =>
            kind === "stage" && taskId === id && meta.stage === "review",
        )
        .map(({ worker }) => worker.harness.model),
    prompts: (id: string) =>
      drivers
        .calls()
        .filter(({ taskId, meta }) => taskId === id && meta.stage === "review")
        .map(({ prompt }) => prompt),
    payloads: async (id: string, type: string) =>
      (await logOf(home, id))
        .filter((e) => e.type === type)
        .map(({ payload }) => payload),
    ofs: async (...args: string[]) => (await cli(args, options)).out,
  };
}

describe("reviewers that are equally independent", BESIDE, () => {
  it("take turns, the one whose last review is longest ago first (AC1)", async () => {
    const f = await factoryWith(rolesOf(SOL, GLM));
    const ids: string[] = [];
    for (let n = 0; n < 4; n += 1) ids.push(await f.run());
    expect(ids.map(f.asked)).toEqual([
      [SOL.model],
      [GLM.model],
      [SOL.model],
      [GLM.model],
    ]);
    const [, second = "", third = ""] = ids;
    expect(await f.payloads(second, "review.assigned")).toEqual([
      expect.objectContaining({
        why: "turn",
        candidates: [
          {
            ...SOL,
            independence: "different-family",
            lastReviewAt: "2026-12-25T09:00:00.000Z",
          },
          { ...GLM, independence: "different-family" },
        ],
      }),
    ]);
    expect(await f.ofs("show", third)).toContain(
      "  reviewer: codex/gpt-6.1-sol (its turn)\n",
    );
    expect(await f.ofs("log", third)).toContain("; its turn)");
  });

  it("keep a task that is sent back, whose turn it is or not (AC2)", async () => {
    const f = await factoryWith(rolesOf(SOL, GLM));
    const id = await f.run({}, 1);
    expect(f.asked(id)).toEqual([SOL.model, SOL.model]);
    expect(await f.payloads(id, "review.assigned")).toMatchObject([
      { visit: 1, why: "turn" },
      { visit: 2, why: "own" },
    ]);
    expect(await f.ofs("show", id)).toContain("(reviewed this task before)");
    expect(f.asked(await f.run())).toEqual([GLM.model]);
  });

  it("keep it on their escalation model when its risk has risen", async () => {
    const escalation = { model: "gpt-6.1-sol-max" };
    const f = await factoryWith(
      rolesOf(
        { ...GLM, escalation: { model: "zai/glm-6-max" } },
        {
          ...SOL,
          escalation,
        },
      ),
      {
        risk: {
          default: "medium",
          rules: [{ tier: "high", paths: ["src/risky.js"] }],
        },
      },
    );
    await f.run();
    const id = await f.run({}, 1);
    // The turn would be the other one's: its escalation model was never given a review.
    expect(f.asked(id)).toEqual([SOL.model, escalation.model]);
  });

  it("do not count a task on which they may not work as a turn", async () => {
    const f = await factoryWith(rolesOf(GEMINI, SOL));
    const unattended = await f.run({ OFS_AGENT_SESSION: "1" });
    expect(f.asked(unattended)).toEqual([SOL.model]);
    expect(await f.payloads(unattended, "agent.passed_over")).toHaveLength(1);
    // Never asked, so it is before the one that was.
    expect(f.asked(await f.run())).toEqual([GEMINI.model]);
    expect(f.asked(await f.run())).toEqual([SOL.model]);
  });
});

describe("a reviewer whose agent is at its usage limit", BESIDE, () => {
  it("is passed over for another one, and the record says why (AC3)", async () => {
    const f = await factoryWith(rolesOf(SOL, GLM));
    f.limit("codex", f.clock.now + 5 * HOUR);
    // The first task finds the limit out: its review goes on with the other one at once.
    const first = await f.run();
    expect(f.asked(first)).toEqual([SOL.model, GLM.model]);
    expect(await f.payloads(first, "turn.limited")).toMatchObject([
      { harness: "codex", refused: true },
    ]);
    const taken = {
      ...GLM,
      visit: 1,
      why: "most-independent",
      candidates: [{ ...SOL, limit: { what: "5-hour limit" } }, GLM],
    };
    expect(await f.payloads(first, "review.assigned")).toMatchObject([
      { ...SOL, visit: 1, why: "turn" },
      taken,
    ]);
    // The time in the log is the refusing agent's: the task did not wait for it.
    expect(await f.ofs("log", first)).toMatch(
      /turn stage refused: codex has reached its 5-hour limit; codex is tried again at \d/,
    );
    // The second does not ask it, though its turn has come.
    const second = await f.run();
    expect(f.asked(second)).toEqual([GLM.model]);
    expect(await f.payloads(second, "turn.limited")).toEqual([]);
    expect(await f.payloads(second, "review.assigned")).toMatchObject([taken]);
    expect(await f.ofs("show", second)).toContain(
      "reviewer: opencode/zai/glm-6 (the most independent left; codex/gpt-6.1-sol is at its 5-hour limit)",
    );
    // The limit is over: it is asked again, and is not forgotten.
    f.clock.now += 6 * HOUR;
    expect(f.asked(await f.run())).toEqual([SOL.model]);
  });

  it("hands a later round over with what it found, and the new one keeps the task", async () => {
    const f = await factoryWith(rolesOf(SOL, GLM));
    f.duringRework(() => f.limit("codex", f.clock.now + HOUR));
    const id = await f.run({}, 2);
    // It was not known to be at its limit, so the second review asks it first.
    expect(f.asked(id)).toEqual([SOL.model, SOL.model, GLM.model, GLM.model]);
    expect(await f.payloads(id, "review.assigned")).toMatchObject([
      { ...SOL, visit: 1 },
      { ...SOL, visit: 2, why: "own" },
      { ...GLM, visit: 2, why: "most-independent" },
      { ...GLM, visit: 3, why: "own" },
    ]);
    expect(f.prompts(id)[2]).toContain(FINDING.description);
  });

  it("leaves the task waiting only when every one is, until the first is free (AC4)", async () => {
    const f = await factoryWith(rolesOf(SOL, GLM));
    const start = f.clock.now;
    f.limit("codex", start + 5 * HOUR);
    f.limit("opencode", start + 2 * HOUR);
    const id = await f.run();
    expect(f.asked(id)).toEqual([SOL.model, GLM.model]);
    const until = new Date(start + 2 * HOUR).toLocaleString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const shown = await f.ofs("show", id);
    expect(shown).toContain("status: waiting_retry");
    expect(shown).toMatch(
      new RegExp(
        `waiting: every reviewer is at its usage limit.*opencode has reached its 5-hour limit until .*${until}`,
      ),
    );
    // A second one asks nobody, and waits for the same.
    const second = await f.run();
    expect(f.asked(second)).toEqual([]);
    expect(await f.payloads(second, "turn.limited")).toMatchObject([
      { harness: "codex", refused: false, others: [{ harness: "opencode" }] },
    ]);
    expect(await f.ofs("show", second)).toContain(
      `goes on at: ${new Date(start + 2 * HOUR + MINUTE).toISOString()}`,
    );
    f.clock.now = start + 2 * HOUR + 2 * MINUTE;
    await f.drain();
    expect(f.asked(id)).toEqual([SOL.model, GLM.model, GLM.model]);
    expect(f.asked(second)).toEqual([GLM.model]);
    expect(await f.ofs("show", second)).toContain("status: completed");
  });
});

it("a reviewer of another vendor comes before one of the author's, every time (AC5)", async () => {
  const f = await factoryWith(rolesOf(SONNET, SOL));
  const [first, second] = [await f.run(), await f.run()];
  expect([f.asked(first), f.asked(second)]).toEqual([[SOL.model], [SOL.model]]);
  expect(await f.payloads(second, "review.assigned")).toMatchObject([
    { why: "most-independent", independence: "different-family" },
  ]);
  // Only its limit gives the review to the less independent one.
  f.limit("codex", f.clock.now + HOUR);
  expect(f.asked(await f.run())).toEqual([SOL.model, SONNET.model]);
});

it("one reviewer is chosen, recorded and waited for as before (AC6)", async () => {
  const f = await factoryWith(rolesOf(SOL));
  f.limit("codex", f.clock.now + HOUR);
  const id = await f.run();
  const [assigned, ...more] = await f.payloads(id, "review.assigned");
  expect(more).toEqual([]);
  expect(Object.keys(assigned ?? {}).toSorted()).toEqual([
    "adapter",
    "author",
    "authorAdapter",
    "authorModel",
    "escalated",
    "escalationMissing",
    "independence",
    "model",
    "role",
    "rules",
    "visit",
  ]);
  const [limited] = await f.payloads(id, "turn.limited");
  expect(limited).not.toHaveProperty("others");
  const shown = await f.ofs("show", id);
  expect(shown).toContain("waiting: codex has reached its 5-hour limit until");
  expect(shown).not.toContain("reviewer: ");
  f.clock.now += 2 * HOUR;
  await f.drain();
  expect(f.asked(id)).toEqual([SOL.model, SOL.model]);
});
