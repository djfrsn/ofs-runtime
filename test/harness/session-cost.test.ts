/**
 * A turn's cost when the agent reports a total that is cumulative for its session: the share is
 * taken from the live session, and after a `session/load` from the task's log. The agent is the
 * scripted one, whose total grows by 0.01 each turn and is kept with its session; the log is a
 * real store's, written with the events the executor writes for a turn.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newEvent, type NewEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { sessionConfigured } from "../../src/exec/turn-cost.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { previousCostIn } from "../../src/harness/turn-usage.js";
import type { TurnResult, TurnUsage } from "../../src/model/types.js";
import { useTempHome } from "../exec/helpers.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

const ctx = useTempHome();
const TASK = "task-1";
const KEY = "task-1:coder";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
let store: Store;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
  store = Store.open({ name: "cost", root: join(ctx.home, "cost") });
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((d) => d.close()));
  work.cleanup();
  state.cleanup();
});

/** A driver as the runtime builds it: its sessions and the earlier costs come from the store. */
function makeDriver(): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: mockAdapter(state.dir) },
    sessions: store.sessions,
    previousCost: previousCostIn(store),
  });
  drivers.push(driver);
  return driver;
}

function append(...events: NewEvent[]): void {
  store.append(TASK, events, { runId: `${TASK}/root` });
}

/** `turn.completed` of a conversation, with this usage. */
function completed(usage: TurnUsage | undefined, sessionKey = KEY): NewEvent {
  const payload = {
    kind: "stage" as const,
    sessionKey,
    attempt: 1,
    prompt: store.putText("prompt"),
    reply: store.putText("reply"),
    toolCalls: 0,
  };
  return newEvent("turn.completed", usage ? { ...payload, usage } : payload);
}

/** Runs one turn; `record` says what of its usage goes into the log (default: all of it). */
async function run(
  driver: AcpAgentDriver,
  record: (usage: TurnUsage | undefined) => TurnUsage | undefined = (u) => u,
): Promise<TurnResult> {
  const request = turn(work.dir, "@echo");
  request.onSession = (opened, configured) =>
    append(sessionConfigured(request, opened, configured));
  const result = await driver.runTurn(request);
  append(completed(record(result.usage)));
  return result;
}

/** Sets the total the agent's saved session goes on from. */
function setAgentTotal(sessionId: string | undefined, cost: number): void {
  const file = join(state.dir, `${sessionId}.json`);
  const saved: unknown = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify(Object.assign({}, saved, { cost })));
}

/** The usage as a runtime before `sessionCostUsd` recorded it. */
function oldUsage(costUsd: number): TurnUsage {
  return { inputTokens: 10, outputTokens: 5, costUsd };
}

describe("the cost of a turn whose agent reports a total for its session", () => {
  it("is the turn's share in one live session", async () => {
    const driver = makeDriver();
    const one = await run(driver);
    const two = await run(driver);
    expect(one.usage?.costUsd).toBeCloseTo(0.01, 9);
    expect(two.usage?.costUsd).toBeCloseTo(0.01, 9);
    expect(two.usage?.sessionCostUsd).toBeCloseTo(0.02, 9);
  });

  it("is the turn's share after the session was loaded again", async () => {
    const first = makeDriver();
    const one = await run(first);
    await first.close();
    setAgentTotal(one.sessionId, 7.15);
    const second = makeDriver();
    const two = await run(second);
    expect(two.sessionId).toBe(one.sessionId);
    expect(two.usage?.sessionCostUsd).toBeCloseTo(7.16, 9);
    expect(two.usage?.costUsd).toBeCloseTo(7.16 - 0.01, 9);
    // The live session goes on from its own total, and a second load from the last one logged.
    expect((await run(second)).usage?.costUsd).toBeCloseTo(0.01, 9);
    await second.close();
    expect((await run(makeDriver())).usage?.costUsd).toBeCloseTo(0.01, 9);
  });

  it("is the whole figure when the loaded session's agent started its total again", async () => {
    const first = makeDriver();
    await run(first);
    const two = await run(first);
    await first.close();
    setAgentTotal(two.sessionId, 0);
    const second = makeDriver();
    const three = await run(second);
    expect(three.resumed).toBe(true);
    expect(three.usage?.costUsd).toBe(0.01);
    // The new count is what the next turn is measured against, also after another load.
    await second.close();
    const four = await run(makeDriver());
    expect(four.usage?.sessionCostUsd).toBeCloseTo(0.02, 9);
    expect(four.usage?.costUsd).toBeCloseTo(0.01, 9);
  });

  it("is the whole figure when the log holds no usage for the loaded session", async () => {
    const first = makeDriver();
    await run(first, () => undefined);
    await first.close();
    // Another conversation's cost is not this one's.
    append(completed(oldUsage(0.005), "task-1:other"));
    const two = await run(makeDriver());
    expect(two.resumed).toBe(true);
    expect(two.usage?.costUsd).toBeCloseTo(0.02, 9);
  });

  // A task that waits at a gate while the runtime is updated has only the old usage in its log.
  it("reads the total from turns recorded before the total was", async () => {
    const first = makeDriver();
    const one = await run(first, () => oldUsage(1));
    await run(first, () => oldUsage(2));
    await first.close();
    setAgentTotal(one.sessionId, 3.5);
    const second = makeDriver();
    // Shares of a live session are added: 1 + 2 before this turn's 3.51.
    const three = await run(second, () => oldUsage(3.51));
    expect(three.usage?.costUsd).toBeCloseTo(0.51, 9);
    await second.close();
    // That turn is in the log with the whole total, as it was recorded after a load.
    expect((await run(makeDriver())).usage?.costUsd).toBeCloseTo(0.01, 9);
  });

  it("does not count the cost of an earlier session of the same conversation", async () => {
    append(
      newEvent("session.started", {
        sessionKey: KEY,
        sessionId: "gone",
        replayed: false,
      }),
      completed({ ...oldUsage(0.005), sessionCostUsd: 0.005 }),
    );
    const first = makeDriver();
    await run(first, () => undefined);
    await first.close();
    expect((await run(makeDriver())).usage?.costUsd).toBeCloseTo(0.02, 9);
  });
});
