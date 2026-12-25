/**
 * A turn the scripted agent refuses for its usage limit, through the real driver: which failure it
 * is, that the conversation goes on afterwards, and the windows on a turn that ends.
 */
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { agentLimitOf } from "../../src/model/agent-limit.js";
import { HarnessError } from "../../src/harness/errors.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { BESIDE } from "../helpers/beside.js";
import { makeDriver, newKey, state, work } from "./driver-kit.js";
import { mockAdapter, turn } from "./helpers.js";

const RESET = "2026-12-24T19:00:00.000Z";
const REFUSAL = {
  code: -32003,
  message: "Quota exceeded",
  data: { poolId: "plan", meterId: "seven_day", resetsAt: RESET },
};
const WINDOWS = {
  pools: [
    {
      poolId: "plan",
      meters: [
        {
          meterId: "seven_day",
          label: "Weekly limit",
          window: "P7D",
          usedPercent: 81,
          resetsAt: RESET,
        },
      ],
    },
  ],
};

const asClaude = () => mockAdapter(state.dir, { limits: "claude-code" });

async function failureOf(asked: Promise<unknown>): Promise<HarnessError> {
  try {
    await asked;
  } catch (error) {
    if (error instanceof HarnessError) return error;
    throw error;
  }
  throw new Error("expected the turn to fail");
}

/** The prompt of a turn that is refused while its file exists, and the way to end that. */
function refusedTurn(refusal: unknown) {
  const sessionKey = newKey();
  const file = `${sessionKey.replace(":", "-")}.limit`;
  const full = path.join(work.dir, file);
  writeFileSync(full, "");
  return {
    sessionKey,
    reset: () => rmSync(full),
    request: turn(
      work.dir,
      `do the work\n@refuse ${file} ${JSON.stringify(refusal)}`,
      { sessionKey },
    ),
  };
}

describe("a turn refused for a usage limit", BESIDE, () => {
  it("is told from any other failure, with the limit and its reset", async (test) => {
    const driver = makeDriver(test, asClaude());
    const error = await failureOf(driver.runTurn(refusedTurn(REFUSAL).request));
    expect(error).toMatchObject({ code: "usage-limit" });
    expect(agentLimitOf(error)).toMatchObject({
      what: "usage limit",
      resetsAt: Date.parse(RESET),
    });
  });

  it("is a failure like any other when it names a limit of something else", async (test) => {
    const driver = makeDriver(test, asClaude());
    const { request } = refusedTurn({
      code: -32603,
      message: "Internal error: Prompt exceeds the token limit of the model",
      data: {},
    });
    const error = await failureOf(driver.runTurn(request));
    expect(error).toMatchObject({ code: "protocol" });
    expect(agentLimitOf(error)).toBeUndefined();
  });

  it("is a failure like any other for an agent the runtime does not know", async (test) => {
    const driver = makeDriver(test);
    const error = await failureOf(driver.runTurn(refusedTurn(REFUSAL).request));
    expect(error).toMatchObject({ code: "protocol" });
  });

  it.for(["the same process", "another process"])(
    "goes on in the conversation it had, in %s",
    async (where, test) => {
      const sessions = new MemorySessionTable();
      const open = () => makeDriver(test, asClaude(), { sessions });
      const first = open();
      const { sessionKey, request, reset } = refusedTurn(REFUSAL);
      await failureOf(first.runTurn(request));
      const before = sessions.get(sessionKey)?.sessionId;
      expect(before).toBeDefined();
      reset();
      const second = where === "the same process" ? first : open();
      const result = await second.runTurn(request);
      expect(result.sessionId).toBe(before);
      expect(result.resumed).toBe(true);
      // The conversation holds the turn that was refused, and the one asked now is whole.
      expect(JSON.parse(result.text)).toEqual([
        expect.stringContaining("do the work"),
      ]);
    },
  );

  it("is told from the notice Antigravity ends a turn with, and goes on after it", async (test) => {
    const adapter = mockAdapter(state.dir, { limits: "antigravity" });
    const sessions = new MemorySessionTable();
    const driver = makeDriver(test, adapter, { sessions });
    const notice = "⚠ Individual quota reached. Resets in 1h0m0s.";
    const { sessionKey, request, reset } = refusedTurn(
      `I read the file.\n\n${notice}\n`,
    );
    const asked = Date.now();
    const error = await failureOf(driver.runTurn(request));
    expect(error).toMatchObject({ code: "usage-limit" });
    expect(error.message).toContain(notice);
    const limit = agentLimitOf(error);
    expect(limit?.what).toBe("usage limit");
    expect(limit?.resetsAt).toBeGreaterThanOrEqual(asked + 3_600_000);
    const before = sessions.get(sessionKey)?.sessionId;
    expect(before).toBeDefined();
    reset();
    const result = await driver.runTurn(request);
    expect(result).toMatchObject({ sessionId: before, resumed: true });
  });

  it("is an answer like any other when another agent writes that notice", async (test) => {
    const driver = makeDriver(test, asClaude());
    const notice = "⚠ Individual quota reached. Resets in 1h0m0s.";
    const result = await driver.runTurn(refusedTurn(notice).request);
    expect(result.text).toBe(notice);
  });

  it("leaves the windows the agent reports on the turns that end", async (test) => {
    const driver = makeDriver(test, asClaude());
    const ask = (prompt: string) =>
      driver.runTurn(turn(work.dir, prompt, { sessionKey: newKey() }));
    expect((await ask("@echo")).limits).toBeUndefined();
    const reported = await ask(`@quota ${JSON.stringify(WINDOWS)}`);
    expect(reported.limits).toEqual([
      {
        id: "plan/seven_day",
        label: "Weekly limit",
        window: "P7D",
        usedPercent: 81,
        resetsAt: RESET,
      },
    ]);
  });
});
