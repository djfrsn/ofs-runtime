// @module-tag data
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SimulatedCrash } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor, type ExecutorOptions } from "../../src/exec/executor.js";
import { FakeAgent, reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { normalizeEvents } from "../../src/exec/log.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import {
  drive,
  promptsWithoutScratch,
  useTempHome,
  type ScriptedAnswer,
} from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

/**
 * The checks and the `openIf` of the sample factory look at a file. The run nobody kills has the
 * shell do it, and so has the first that is resumed. In the other scenarios, which start one for
 * each of them again, this process looks: they are compared with the run nobody kills, so an answer
 * the shell would not give fails them.
 */
const LOOKS = new Map([
  ["test -f change.txt", (cwd: string) => existsSync(join(cwd, "change.txt"))],
  [
    "grep -q ready change.txt",
    (cwd: string) =>
      readFileSync(join(cwd, "change.txt"), "utf8").includes("ready"),
  ],
  ["test -f hold.flag", (cwd: string) => existsSync(join(cwd, "hold.flag"))],
]);
const looking: Pick<ExecutorOptions, "runCommand"> = {
  runCommand: async (command, { cwd }) => {
    const look = LOOKS.get(command);
    if (look === undefined) throw new Error(`no look for: ${command}`);
    return { exitCode: look(cwd) ? 0 : 1, timedOut: false, output: "" };
  },
};

const ctx = useTempHome();

/**
 * A long path: a gate asked mid-work, a failed check, a review loop, an `openIf` gate and a
 * human release gate.
 */
const OVERRIDES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    visit: 1,
    attempt: 1,
    reply: (t) =>
      t.meta.gate === "clarify"
        ? reply.done(
            { summary: "Draft." },
            { files: { "change.txt": "draft\n" } },
          )
        : reply.needsGate("clarify", "Is -q enough, or also --quiet?"),
  },
  {
    kind: "stage",
    stage: "implement",
    visit: 1,
    attempt: 2,
    reply: reply.done(
      { summary: "Added both." },
      { files: { "change.txt": "ready\n", "hold.flag": "docs pending\n" } },
    ),
  },
  {
    kind: "stage",
    stage: "review",
    visit: 1,
    reply: reply.done({ verdict: "changes requested: add a test" }),
  },
  {
    kind: "edge",
    stage: "review",
    reply: (t) => reply.edge(t.prompt.includes('"approved"') ? 2 : 1),
  },
];
const ANSWERS: ScriptedAnswer[] = [
  { gate: "clarify", text: "Both." },
  { gate: "hold", text: "Docs are in." },
  { gate: "go_live", choice: "ship" },
];
const REQUEST = "Add a quiet mode.";

interface Scenario {
  /** Kill the run right after the n-th committed step. */
  afterStep?: number;
  /** Kill the run when the n-th turn starts, before the agent did anything. */
  onCall?: number;
  /** Kill the run after the n-th turn did its work (files written) but before it was committed. */
  afterTurn?: number;
}

/** An event as `normalizeEvents` gives it: numbered, its other fields kept as they are. */
const NumberedEvent = z.looseObject({
  n: z.number(),
  payload: z.looseObject({}),
});

/**
 * The digest of a kept text that names a gate's id, which `normalizeEvents` has written as `G1`:
 * ids are random, so it differs from run to run. The text itself and its size are still compared.
 */
const GATE_TEXT_DIGEST =
  /"sha256":"[0-9a-f]{64}",(?="size":\d+,"text":"(?:[^"\\]|\\.)*`G\d+`)/g;

/**
 * What must survive a crash: everything except runner bookkeeping, error records and
 * `turn.started`. A crash mid-turn leaves a `turn.started` without its `turn.completed`; the turn
 * is asked again and writes a second one, which `startedTurns` counts.
 */
function comparable(events: OfsEvent[], store: Store): unknown[] {
  const kept = events.filter(
    (e) =>
      !e.type.startsWith("runner.") &&
      e.type !== "error" &&
      e.type !== "turn.started",
  );
  // A prompt is compared as its text, not by digest and size.
  const texts = promptsWithoutScratch(kept, store).map((text) =>
    text?.replaceAll(/gate's id is `[^`]+`/g, "<gate>"),
  );
  return normalizeEvents(kept).map((e, at) => {
    const { n: _n, ...rest } = NumberedEvent.parse(e);
    if (texts[at] !== undefined) rest.payload["prompt"] = texts[at];
    // Each scenario's factory has its own name, so `task.created` records another digest.
    return JSON.parse(
      JSON.stringify(rest)
        .replace(/,?"factoryDigest":"[0-9a-f]{64}"/, "")
        .replaceAll(GATE_TEXT_DIGEST, ""),
    );
  });
}

/** Turns the runtime asked for, completed or not. */
function startedTurns(events: OfsEvent[]): number {
  return events.filter((e) => e.type === "turn.started").length;
}

async function runScenario(
  name: string,
  crash: Scenario,
  commands: Pick<ExecutorOptions, "runCommand"> = looking,
) {
  const factory = sampleFactory(ctx.home, name);
  let offset = 0;
  const open = () => Store.open(factory, { now: () => Date.now() + offset });
  let store = open();
  let steps = 0;
  let calls = 0;
  let crashed = false;
  const make = (crashing: boolean) => {
    const agent = new FakeAgent(sampleScript(OVERRIDES), {
      sessions: store.sessions,
      crashOnCalls:
        crashing && crash.onCall !== undefined ? [crash.onCall] : [],
    });
    const executor = new Executor({
      ...commands,
      factory,
      store,
      driver: {
        runTurn: async (r) => {
          calls += 1;
          const call = calls;
          const result = await agent.runTurn(r);
          if (crashing && crash.afterTurn === call)
            throw new SimulatedCrash(`killed after turn ${call}`);
          return result;
        },
        close: () => agent.close(),
      },
      onStep: () => {
        steps += 1;
        if (crashing && crash.afterStep === steps)
          throw new SimulatedCrash(`killed after step ${steps}`);
      },
    });
    return executor;
  };
  const first = make(true);
  const task = first.createTask(REQUEST);
  const { outcome } = await drive(first, task.id, ANSWERS, () => {
    crashed = true;
    store.close(); // the dead process's connection is gone
    offset += 10 * 60_000; // later than the dead runner's lease
    store = open();
    return make(false);
  });
  const events = store.events(task.id);
  const result = {
    outcome,
    crashed,
    steps,
    calls,
    events,
    comparable: comparable(events, store),
    rebuilt: rebuildTaskState(events),
    stored: store.taskState(task.id),
  };
  store.close();
  return result;
}

/**
 * Runs `scenario` for 1 to `count`, several at a time: each has a factory and a store of its own.
 */
async function each(
  count: number,
  scenario: (n: number) => Promise<void>,
): Promise<void> {
  let next = 1;
  const worker = async () => {
    while (next <= count) {
      const n = next;
      next += 1;
      await scenario(n);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

describe("crash at every step", () => {
  it("continues from the last committed step and ends with the same log", async () => {
    const baseline = await runScenario("baseline", {}, {});
    expect(baseline.outcome.status).toBe("completed");
    expect(baseline.rebuilt).toEqual(baseline.stored);
    const expected = baseline.comparable;
    const totalSteps = baseline.steps;
    const totalCalls = baseline.calls;
    expect(totalSteps).toBeGreaterThan(30);
    // One `turn.started` per turn asked, and a `turn.completed` for each of them.
    expect(startedTurns(baseline.events)).toBe(totalCalls);

    await each(totalSteps, async (n) => {
      // The first is resumed before any check, and has the shell run them all.
      const commands = n === 1 ? {} : looking;
      const run = await runScenario(
        `after-step-${n}`,
        { afterStep: n },
        commands,
      );
      expect(run.crashed, `crash after step ${n}`).toBe(true);
      expect(run.outcome.status, `crash after step ${n}`).toBe("completed");
      expect(run.comparable, `crash after step ${n}`).toEqual(expected);
      expect(run.rebuilt, `crash after step ${n}`).toEqual(run.stored);
      // The resumed runner took over the dead runner's lease, and said so in the log (after the
      // last step the task is already complete and nothing is resumed).
      const tookOver = run.events.some(
        (e) => e.type === "runner.started" && e.payload.takeover !== undefined,
      );
      expect(tookOver, `crash after step ${n}`).toBe(n < totalSteps);
    });

    await each(totalCalls, async (k) => {
      const run = await runScenario(`mid-turn-${k}`, { onCall: k });
      expect(run.crashed, `crash in turn ${k}`).toBe(true);
      expect(run.outcome.status, `crash in turn ${k}`).toBe("completed");
      // The turn in flight was issued again: one more call than the baseline.
      expect(run.calls, `crash in turn ${k}`).toBe(totalCalls + 1);
      expect(run.comparable, `crash in turn ${k}`).toEqual(expected);
      expect(run.rebuilt, `crash in turn ${k}`).toEqual(run.stored);
      // The turn that died was announced, and announced again when it was asked again.
      expect(startedTurns(run.events), `crash in turn ${k}`).toBe(
        totalCalls + 1,
      );
    });

    await each(totalCalls, async (k) => {
      const run = await runScenario(`after-turn-${k}`, { afterTurn: k });
      expect(run.crashed, `crash after turn ${k}`).toBe(true);
      expect(run.outcome.status, `crash after turn ${k}`).toBe("completed");
      expect(run.calls, `crash after turn ${k}`).toBe(totalCalls + 1);
      expect(run.comparable, `crash after turn ${k}`).toEqual(expected);
      expect(run.rebuilt, `crash after turn ${k}`).toEqual(run.stored);
      expect(startedTurns(run.events), `crash after turn ${k}`).toBe(
        totalCalls + 1,
      );
    });
  }, 120_000);
});
