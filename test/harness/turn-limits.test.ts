/**
 * How long a turn may run: the stall limit, the optional hard limit on wall time, and what
 * counts as activity (docs/harness.md). The mock agent plays a working agent (`@tick`), a
 * hanging command (`@tool-hang`) and a silent one (`@sleep`), so no test waits for minutes.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PausableLimits } from "../../src/exec/work.js";
import type { AdapterConfig } from "../../src/harness/adapters.js";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import type { TurnLimits } from "../../src/model/types.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

const PARENT_ENV = {
  PATH: process.env["PATH"] ?? "",
  HOME: process.env["HOME"] ?? "",
};

/**
 * These two mock commands never answer a cancel, so the driver waits out its grace before it
 * kills the agent: 10 s by default, which the tests here do not look at.
 */
const SHORT_GRACE = { cancelGraceMs: 200 };

/**
 * For a turn that must end well on a driver whose stall limit is a fraction of a second: the
 * small limit belongs to the turn that is cut. A turn that has to answer would otherwise race
 * it, and lose on a loaded machine, where the mock's answer can take longer than 0.3 s.
 */
const NOT_UNDER_TEST = { limits: { stallMs: 60_000 } };

/** The driver's events that say the agent sent something in its turn. */
const SENT = new Set<HarnessEvent["type"]>(["text", "tool-call", "permission"]);

/**
 * Driver options for a turn that must hear from its agent within a small limit. How long a
 * message takes to come is up to the machine, so the turn is not charged for that wait (`paused`,
 * as for a wait for the work pool):
 *
 * - `first`: the limit runs from the agent's first message, however late that is;
 * - `latest`: it counts the time up to the agent's latest message, and not the wait for the next.
 *
 * That a message came is read from the driver's events, not from the activity under test: when
 * one is not counted as activity, the clock runs all the same and the turn is cut.
 */
function chargedBy(message: "first" | "latest", limits: TurnLimits) {
  let heardAt: number | undefined;
  const turnLimits: PausableLimits = {
    ...limits,
    paused: (since) => {
      const now = Date.now();
      if (heardAt === undefined) return now - since;
      return message === "first"
        ? Math.max(0, heardAt - since)
        : now - Math.max(since, heardAt);
    },
  };
  const onEvent = ({ type }: HarnessEvent): void => {
    if (!SENT.has(type)) return;
    if (message === "latest" || heardAt === undefined) heardAt = Date.now();
  };
  return { turnLimits, onEvent };
}

/**
 * A silent turn. The file says that the agent has its prompt, which it cannot say by a message:
 * a cancel that reaches the agent together with the prompt is missed by `@sleep`, and the driver
 * then waits out its grace and kills the agent.
 */
const SILENT = "@write started yes\n@sleep";

/** Limits of a `SILENT` turn that do not cut it before the agent has its prompt. */
function onceStarted(limits: TurnLimits): PausableLimits {
  const started = path.join(work.dir, "started");
  let notYetAt = 0;
  return {
    ...limits,
    paused: (since) => {
      if (!existsSync(started)) notYetAt = Date.now();
      return Math.max(0, notYetAt - since);
    },
  };
}

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((d) => d.close()));
  work.cleanup();
  state.cleanup();
});

function makeDriver(
  options: Partial<AcpAgentDriverOptions> = {},
  adapter: AdapterConfig = mockAdapter(state.dir),
): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: adapter },
    env: PARENT_ENV,
    ...options,
  });
  drivers.push(driver);
  return driver;
}

async function rejection(promise: Promise<unknown>): Promise<HarnessError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HarnessError) return error;
    throw error;
  }
  throw new Error("expected the turn to fail");
}

describe("AcpAgentDriver turn limits", () => {
  it("cuts a silent turn at the stall limit and says what to raise", async () => {
    const driver = makeDriver({ turnLimits: onceStarted({ stallMs: 300 }) });
    const error = await rejection(driver.runTurn(turn(work.dir, SILENT)));
    expect(error.code).toBe("timeout");
    expect(error.message).toContain("showed no activity for 0.3 s");
    expect(error.message).toContain("it sent nothing at all after the turn");
    expect(error.message).toContain("x-ofs.turn.stallSeconds");
    expect(error.message).not.toContain("did not finish the turn within");
    expect(error.cut).toMatchObject({ limit: "stall", limitSeconds: 0.3 });
    expect(error.cut?.lastActivityAt).toMatch(/^\d{4}-/);
    expect(error.cut?.lastActivity).toBeUndefined();
    // The session is still usable after the cut.
    const next = await driver.runTurn(
      turn(work.dir, "after\n@echo", NOT_UNDER_TEST),
    );
    expect(next.resumed).toBe(true);
  });

  it("lets a turn run as long as the agent keeps sending, with no limit on wall time", async () => {
    const driver = makeDriver(chargedBy("latest", { stallMs: 250 }));
    // Ten updates of five kinds, 60 ms apart: the turn outlives its stall limit twice over.
    const result = await driver.runTurn(turn(work.dir, "@tick 10 60"));
    expect(result.stopReason).toBe("end_turn");
    expect(result.text).toContain("tick 0");
  });

  it("cuts a turn whose tool call hangs, naming the tool call", async () => {
    const driver = makeDriver({
      ...chargedBy("first", { stallMs: 300 }),
      ...SHORT_GRACE,
    });
    const error = await rejection(
      driver.runTurn(turn(work.dir, "@tool-hang npm test")),
    );
    expect(error.code).toBe("timeout");
    expect(error.cut?.limit).toBe("stall");
    expect(error.cut?.lastActivity).toBe(
      'tool call "npm test" (execute, pending)',
    );
    expect(error.message).toContain('tool call "npm test" (execute, pending)');
  });

  it("counts a permission request as activity", async () => {
    const driver = makeDriver({
      ...chargedBy("first", { stallMs: 300 }),
      ...SHORT_GRACE,
    });
    const error = await rejection(
      driver.runTurn(turn(work.dir, "@permission-hang ls")),
    );
    expect(error.cut?.lastActivity).toBe('permission request for "execute ls"');
  });

  it("cuts an active turn at the hard limit when one is set", async () => {
    const driver = makeDriver(
      chargedBy("first", { stallMs: 10_000, maxMs: 300 }),
    );
    const error = await rejection(
      driver.runTurn(turn(work.dir, "@tick 50 20")),
    );
    expect(error.code).toBe("timeout");
    expect(error.message).toContain("`x-ofs.turn.maxSeconds` 0.3 s");
    expect(error.message).toContain("still running the turn");
    expect(error.cut).toMatchObject({ limit: "max", limitSeconds: 0.3 });
    expect(error.cut?.lastActivity).toBeDefined();
  });

  it("takes the limits of the turn request over the driver's default", async () => {
    const driver = makeDriver({ turnLimits: { stallMs: 60_000 } });
    const limits = onceStarted({ stallMs: 200 });
    const error = await rejection(
      driver.runTurn(turn(work.dir, SILENT, { limits })),
    );
    expect(error.cut?.limitSeconds).toBe(0.2);
  });
});
