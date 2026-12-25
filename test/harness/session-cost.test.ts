/**
 * A turn's cost when the agent reports a total that is cumulative for its session: the share is
 * taken from the live session, and after a `session/load` from the task's log. The agent is the
 * scripted one, whose total grows by 0.01 each turn and is kept with its session; the log is a
 * real store's, written with the events the executor writes for a turn.
 *
 * Each test is a conversation of a task of its own, in one store. Where a session is loaded again,
 * it is by another runtime's agent, which never had it: three such runtimes serve all the tests,
 * since starting an agent is what takes the time. The first test of a load closes each runtime
 * before the next one starts, as a restart does.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newEvent, type NewEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { sessionConfigured } from "../../src/exec/turn-cost.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { previousCostIn } from "../../src/harness/turn-usage.js";
import type { TurnResult, TurnUsage } from "../../src/model/types.js";
import { BESIDE } from "../helpers/beside.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
let home: ReturnType<typeof tempDir>;
let store: Store;
const drivers: AcpAgentDriver[] = [];

beforeAll(() => {
  work = tempDir("work");
  state = tempDir("state");
  home = tempDir("cost");
  store = Store.open(
    { name: "cost", root: join(home.dir, "cost") },
    { env: { ...process.env, OFS_HOME: home.dir } },
  );
});

afterAll(async () => {
  await Promise.all(drivers.splice(0).map((d) => d.close()));
  store.close();
  for (const dir of [work, state, home]) dir.cleanup();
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

const kept = new Map<string, AcpAgentDriver>();

/** A runtime the tests share: a conversation goes from one to the next and never back. */
function runtime(which: "first" | "second" | "third"): AcpAgentDriver {
  const driver = kept.get(which) ?? makeDriver();
  kept.set(which, driver);
  return driver;
}

let conversations = 0;

/** A conversation of a task of its own. */
function conversation() {
  conversations += 1;
  const taskId = `task-${conversations}`;
  const sessionKey = `${taskId}:coder`;

  const append = (...events: NewEvent[]): void => {
    store.append(taskId, events, { runId: `${taskId}/root` });
  };

  /** `turn.completed` of a conversation of the task, with this usage. */
  const completed = (
    usage: TurnUsage | undefined,
    of = sessionKey,
  ): NewEvent => {
    const payload = {
      kind: "stage" as const,
      sessionKey: of,
      attempt: 1,
      prompt: store.putText("prompt"),
      reply: store.putText("reply"),
      toolCalls: 0,
    };
    return newEvent("turn.completed", usage ? { ...payload, usage } : payload);
  };

  /** Runs one turn; `record` says what of its usage goes into the log (default: all of it). */
  const run = async (
    driver: AcpAgentDriver,
    record: (usage: TurnUsage | undefined) => TurnUsage | undefined = (u) => u,
  ): Promise<TurnResult> => {
    const request = turn(work.dir, "@echo", { taskId, sessionKey });
    request.onSession = (opened, configured) =>
      append(sessionConfigured(request, opened, configured));
    const result = await driver.runTurn(request);
    append(completed(record(result.usage)));
    return result;
  };

  return { taskId, sessionKey, append, completed, run };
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

describe(
  "the cost of a turn whose agent reports a total for its session",
  BESIDE,
  () => {
    it("is the turn's share in one live session", async () => {
      const { run } = conversation();
      const one = await run(runtime("first"));
      const two = await run(runtime("first"));
      expect(one.usage?.costUsd).toBeCloseTo(0.01, 9);
      expect(two.usage?.costUsd).toBeCloseTo(0.01, 9);
      expect(two.usage?.sessionCostUsd).toBeCloseTo(0.02, 9);
    });

    it("is the turn's share after the session was loaded again", async () => {
      const { run } = conversation();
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
      const { run } = conversation();
      await run(runtime("first"));
      const two = await run(runtime("first"));
      setAgentTotal(two.sessionId, 0);
      const three = await run(runtime("second"));
      expect(three.resumed).toBe(true);
      expect(three.usage?.costUsd).toBe(0.01);
      // The new count is what the next turn is measured against, also after another load.
      const four = await run(runtime("third"));
      expect(four.usage?.sessionCostUsd).toBeCloseTo(0.02, 9);
      expect(four.usage?.costUsd).toBeCloseTo(0.01, 9);
    });

    it("is the whole figure when the log holds no usage for the loaded session", async () => {
      const { taskId, append, completed, run } = conversation();
      await run(runtime("first"), () => undefined);
      // Another conversation's cost is not this one's.
      append(completed(oldUsage(0.005), `${taskId}:other`));
      const two = await run(runtime("second"));
      expect(two.resumed).toBe(true);
      expect(two.usage?.costUsd).toBeCloseTo(0.02, 9);
    });

    // A task that waits at a gate while the runtime is updated has only the old usage in its log.
    it("reads the total from turns recorded before the total was", async () => {
      const { run } = conversation();
      const one = await run(runtime("first"), () => oldUsage(1));
      await run(runtime("first"), () => oldUsage(2));
      setAgentTotal(one.sessionId, 3.5);
      // Shares of a live session are added: 1 + 2 before this turn's 3.51.
      const three = await run(runtime("second"), () => oldUsage(3.51));
      expect(three.usage?.costUsd).toBeCloseTo(0.51, 9);
      // That turn is in the log with the whole total, as it was recorded after a load.
      expect((await run(runtime("third"))).usage?.costUsd).toBeCloseTo(0.01, 9);
    });

    it("does not count the cost of an earlier session of the same conversation", async () => {
      const { sessionKey, append, completed, run } = conversation();
      append(
        newEvent("session.started", {
          sessionKey,
          sessionId: "gone",
          replayed: false,
        }),
        completed({ ...oldUsage(0.005), sessionCostUsd: 0.005 }),
      );
      await run(runtime("first"), () => undefined);
      expect((await run(runtime("second"))).usage?.costUsd).toBeCloseTo(
        0.02,
        9,
      );
    });
  },
);
