/**
 * The reviewer and the author of a task nobody attends (docs/review.md): an agent for attended
 * work only is not chosen, whatever its independence, and with no other one the review waits. The
 * task is started as an agent the runtime runs for another task starts one.
 */
import { describe, expect, it } from "vitest";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import { logOf, registered, reviewRules } from "./helpers.js";
import type { Roles } from "./machines.js";

const temp = useTemp();

const GEMINI = { adapter: "antigravity", model: "gemini-4-neon" };
const OPUS = { adapter: "claude-code", model: "opus" };
const SONNET = { adapter: "claude-code", model: "sonnet" };

/** Runs a task with these roles as far as it goes; its log, and the agent of each stage turn. */
async function run(roles: Roles, env: NodeJS.ProcessEnv) {
  const { home, repo } = await registered(temp, roles);
  const drivers = fakeDrivers(reviewRules());
  const opts = {
    home,
    driverFactory: drivers.factory,
    env: { GEMINI_API_KEY: "", GOOGLE_API_KEY: "" },
  };
  const queued = await cli(["run", "Add a greet function.", "--detach"], {
    ...opts,
    cwd: repo,
    env: { ...opts.env, ...env },
  });
  const start = await cli(["start", "--drain"], opts);
  expect(start.code, start.out + start.err).toBe(0);
  const log = await logOf(home, taskIdFrom(queued.out));
  return {
    out: start.out,
    payloads: (type: string) =>
      log.filter((e) => e.type === type).map(({ payload }) => payload),
    agents: drivers
      .calls()
      .filter(({ kind }) => kind === "stage")
      .map(({ meta, worker }) => `${meta.stage}: ${worker.harness.model}`),
  };
}

const NOBODY = { OFS_AGENT_SESSION: "1" };

describe("a reviewer that is for attended work only", () => {
  const worker = OPUS;
  const reviewer = { ...GEMINI, candidates: [SONNET] };

  it("reviews a person's task and is passed over on another's", async () => {
    const attended = await run({ worker, reviewer }, {});
    expect(attended.agents).toEqual([
      "implement: opus",
      "review: gemini-4-neon",
    ]);
    expect(attended.payloads("agent.passed_over")).toEqual([]);

    const nobody = await run({ worker, reviewer }, NOBODY);
    expect(nobody.agents).toEqual(["implement: opus", "review: sonnet"]);
    expect(nobody.payloads("review.assigned")).toMatchObject([
      { model: "sonnet", independence: "different-model" },
    ]);
    expect(nobody.payloads("agent.passed_over")).toMatchObject([
      {
        role: "reviewer",
        passed: [{ harness: "antigravity", model: "gemini-4-neon" }],
        takes: { harness: "claude-code", model: "sonnet" },
      },
    ]);
  });

  it("leaves the task waiting before the review when nobody else is named", async () => {
    const { agents, out, payloads } = await run(
      { worker, reviewer: GEMINI },
      NOBODY,
    );
    expect(agents).toEqual(["implement: opus"]);
    expect(out).toContain("no agent is named that may do the next turn");
    expect(out).toContain("roles.reviewer");
    expect(payloads("agent.passed_over")).toHaveLength(1);
  });
});

it("knows the family of the candidate that wrote the change", async () => {
  const { payloads } = await run(
    {
      worker: { ...GEMINI, candidates: [{ ...OPUS, family: "house" }] },
      reviewer: SONNET,
    },
    NOBODY,
  );
  expect(payloads("review.assigned")).toMatchObject([
    {
      authorAdapter: "claude-code",
      authorModel: "opus",
      independence: "different-family",
    },
  ]);
});
