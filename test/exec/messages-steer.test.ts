/**
 * A person's message into a turn that is running (docs/execution.md, "A person's message to a
 * running task"), with the scripted agent: what the agent is given, one delivery in the log, and
 * the earlier rule where the agent did not take it or the runner died before the commit. That a
 * real agent's process takes one is `test/harness/steering.test.ts`.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Steer } from "../../src/model/steer.js";
import type { TurnRequest } from "../../src/model/types.js";
import type { EventOf } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, type FakeReply } from "../../src/exec/fake-agent.js";
import { renderTrace } from "../../src/exec/log.js";
import type { Who } from "../../src/exec/interventions.js";
import { taskThread } from "../../src/exec/message-log.js";
import { writeMessage } from "../../src/exec/message-send.js";
import { Store } from "../../src/exec/store.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const WORDS = "Keep the old flag too.";
const INTRO =
  "# A message from a person\n\nA person wrote this to you while the task runs:\n\n";
const HUMAN = { by: "human", channel: "cli", interactive: true };
const DONE = reply.done({ summary: "done" });

/** What an agent does in a turn; `took` waits until it has been handed so many texts. */
type InTurn = (
  turn: TurnRequest,
  took: (count: number) => Promise<string[]>,
) => Promise<FakeReply>;

/** foreman -> implement (builder) -> polish (builder) -> end; both stages' agents run `inTurn`. */
class Bench {
  private offset = 0;
  private readonly factory = makeFactory({
    name: "steer",
    root: join(ctx.home, "checkouts", "steer"),
    workers: { foreman: { role: "foreman" }, builder: {} },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: { worker: "builder", outputs: "A summary.", to: "polish" },
        polish: { worker: "builder", outputs: "A summary.", to: "end" },
      },
    },
  });
  private readonly inTurn: InTurn;
  /** Whether the agent takes the `n`th text it is handed. */
  private readonly takes: (n: number) => boolean;
  readonly calls: TurnRequest[] = [];
  /** Every text the agent was handed during a turn, taken or not. */
  readonly handed: string[] = [];
  store: Store;
  executor: Executor;
  readonly taskId: string;

  constructor(inTurn: InTurn, takes: (n: number) => boolean = () => true) {
    this.inTurn = inTurn;
    this.takes = takes;
    this.store = this.open();
    this.executor = this.make();
    this.taskId = this.executor.createTask("Add a quiet mode.").id;
  }

  private open(): Store {
    return Store.open(this.factory, { now: () => Date.now() + this.offset });
  }

  private make(): Executor {
    const agent = new FakeAgent((turn) => this.play(turn), {
      sessions: this.store.sessions,
    });
    return new Executor({
      factory: this.factory,
      store: this.store,
      driver: agent,
      cancelPollMs: 10,
    });
  }

  private async play(turn: TurnRequest): Promise<FakeReply> {
    this.calls.push(turn);
    const texts: string[] = [];
    const steer: Steer = async (text) => {
      this.handed.push(text);
      const taken = this.takes(this.handed.length);
      if (taken) texts.push(text);
      return taken;
    };
    turn.onSteerable?.(steer);
    return this.inTurn(turn, async (count) => {
      await expect
        .poll(() => texts.length, { timeout: 10_000, interval: 5 })
        .toBe(count);
      return texts;
    });
  }

  /** The state after the process died: its lease has run out and another one opens the log. */
  restart(): void {
    this.store.close();
    this.offset += 10 * 60_000;
    this.store = this.open();
    this.executor = this.make();
  }

  say(text = WORDS, to = "builder", who: Partial<Who> = {}) {
    const from = { ...HUMAN, ...who };
    return writeMessage(this.store, this.taskId, { text, to }, from);
  }

  /** A message held until the worker's turn has ended. */
  hold(text = WORDS) {
    const message = { text, to: "builder", way: "after-turn" } as const;
    return writeMessage(this.store, this.taskId, message, HUMAN);
  }

  async completes(): Promise<void> {
    const { status } = await this.executor.run(this.taskId);
    expect(status).toBe("completed");
  }

  delivered(): EventOf<"message.delivered">["payload"][] {
    return this.store
      .eventsOf(this.taskId, ["message.delivered"])
      .map((e) => e.payload);
  }

  /** The stage turns asked for, each with whether its prompt carries a message. */
  turns(): Array<[string | undefined, boolean]> {
    return this.calls.map((c) => [c.meta.stage, c.prompt.startsWith(INTRO)]);
  }
}

const first = (turn: TurnRequest) => turn.meta.stage === "implement";

describe("a message during a turn whose agent takes it", () => {
  it("reaches the agent in that turn, is delivered once and asks for no other turn", async () => {
    let handed: string[] = [];
    const bench: Bench = new Bench(async (turn, took) => {
      if (first(turn)) {
        bench.say();
        handed = await took(1);
      }
      return DONE;
    });
    await bench.completes();
    expect(handed).toEqual([
      expect.stringMatching(
        /^# A message from a person\n\nA person wrote this to you while the task runs:\n\nKeep the old flag too\.\n\n---\n\nThe runtime sent you this while your turn runs\./,
      ),
    ]);
    expect(bench.handed).toHaveLength(1);
    expect(bench.turns()).toEqual([
      ["implement", false],
      ["polish", false],
    ]);

    const [sent] = bench.store.eventsOf(bench.taskId, ["message.sent"]);
    const [turn] = bench.store.eventsOf(bench.taskId, ["turn.completed"]);
    const [payload, ...more] = bench.delivered();
    expect(more).toEqual([]);
    expect(payload).toEqual({
      messages: [sent?.id],
      sessionKey: `${bench.taskId}:builder`,
      duringTurnAt: expect.any(String),
    });
    const at = payload?.duringTurnAt ?? "";
    expect(at >= (sent?.time ?? "?") && at <= (turn?.time ?? "")).toBe(true);
    expect(taskThread(bench.store, bench.taskId)).toContainEqual(
      expect.objectContaining({
        text: WORDS,
        deliveredAt: at,
        duringTurn: true,
      }),
    );
    // The deterministic trace holds no times.
    const trace = renderTrace(bench.store.events(bench.taskId));
    expect(trace).toMatch(/1 message delivered to builder during the turn$/m);
    // A conversation that has to be told again is told of the message too.
    expect(bench.store.turns(bench.taskId)[0]?.prompt).toContain(
      `Do the implement work.`,
    );
    expect(bench.store.turns(bench.taskId)[0]?.prompt).toContain(WORDS);
  });

  it("goes in beside one the prompt carried, each delivered in its own way, in order", async () => {
    const bench: Bench = new Bench(async (turn, took) => {
      if (first(turn)) {
        bench.say("Second.");
        await took(1);
        bench.say("Third.");
        await took(2);
      }
      return DONE;
    });
    const one = bench.say("First.");
    await bench.completes();
    expect(bench.turns()[0]).toEqual(["implement", true]);
    const ids = bench.store
      .eventsOf(bench.taskId, ["message.sent"])
      .map((e) => e.id);
    expect(ids[0]).toBe(one.id);
    expect(
      bench.delivered().map((p) => [p.messages, p.duringTurnAt !== undefined]),
    ).toEqual([
      [[ids[0]], false],
      [[ids[1]], true],
      [[ids[2]], true],
    ]);
  });

  it("quotes a delegate's lines, as in a prompt", async () => {
    const bench: Bench = new Bench(async (turn, took) => {
      if (first(turn)) {
        const delegated = {
          delegate: "bot",
          for: "sam",
          rule: { factory: "steer", commands: ["say"] },
        };
        const who = { by: "delegate", delegated };
        bench.say("One.\nTwo.", "builder", who);
        await took(1);
      }
      return DONE;
    });
    await bench.completes();
    expect(bench.handed[0]).toContain(
      "From bot, a delegate of a person:\n\n> One.\n> Two.\n",
    );
  });
});

describe("a message held until the turn ends", () => {
  it("stays out of the running turn, which takes one sent without a way, and goes with the next prompt", async () => {
    const bench: Bench = new Bench(async (turn, took) => {
      if (first(turn) && bench.calls.length === 1) {
        bench.hold("Held.");
        // Sent after it and taken: the runner has looked at both.
        bench.say("At once.");
        await took(1);
      }
      return DONE;
    });
    await bench.completes();
    expect(bench.handed).toHaveLength(1);
    expect(bench.handed[0]).toContain("At once.");
    expect(bench.handed[0]).not.toContain("Held.");
    // By the rule for an agent that takes none: one more turn in the visit.
    expect(bench.turns()).toEqual([
      ["implement", false],
      ["implement", true],
      ["polish", false],
    ]);
    expect(bench.calls[1]?.prompt.startsWith(`${INTRO}Held.\n`)).toBe(true);
    const [held, atOnce] = bench.store.eventsOf(bench.taskId, ["message.sent"]);
    expect(held?.payload.way).toBe("after-turn");
    expect(atOnce?.payload).not.toHaveProperty("way");
    expect(
      bench.delivered().map((p) => [p.messages, p.duringTurnAt !== undefined]),
    ).toEqual([
      [[atOnce?.id], true],
      [[held?.id], false],
    ]);
    expect(renderTrace(bench.store.events(bench.taskId))).toContain(
      "via cli, held until its turn ends: ",
    );
  });

  it("is delivered once when its runner dies in that turn, and when it dies in the one that carries it", async () => {
    let deaths = 0;
    const bench: Bench = new Bench(async (turn) => {
      if (!first(turn) || deaths === 2) return DONE;
      if (deaths === 0) bench.hold();
      deaths += 1;
      return { ...DONE, crash: true };
    });
    for (const _ of [1, 2]) {
      await expect(bench.executor.run(bench.taskId)).rejects.toThrow("crashed");
      expect(bench.delivered()).toEqual([]);
      bench.restart();
    }
    await bench.completes();
    expect(bench.handed).toEqual([]);
    expect(bench.turns()).toEqual([
      ["implement", false],
      ["implement", true],
      ["implement", true],
      ["polish", false],
    ]);
    expect(bench.delivered()).toHaveLength(1);
  });

  it("is delivered once when its runner is stopped after the turn and before the next prompt", async () => {
    const stop = new AbortController();
    const bench: Bench = new Bench(async (turn) => {
      if (first(turn) && bench.calls.length === 1) {
        bench.hold();
        stop.abort();
      }
      return DONE;
    });
    const stopped = await bench.executor.run(bench.taskId, {
      stop: stop.signal,
    });
    expect(stopped.status).toBe("running");
    expect(bench.delivered()).toEqual([]);
    bench.restart();
    await bench.completes();
    expect(bench.turns().filter(([, carries]) => carries)).toEqual([
      ["implement", true],
    ]);
    expect(bench.delivered()).toHaveLength(1);
  });
});

it("while the turn runs its record names the messages the agent has: of its prompt, and those it took", async () => {
  const seen: Array<readonly string[] | undefined> = [];
  const live = () => bench.store.liveTurns(bench.taskId)[0]?.messages;
  const bench: Bench = new Bench(async (turn, took) => {
    if (!first(turn)) return DONE;
    seen.push(live());
    bench.say("The second.");
    await took(1);
    await expect.poll(() => live()?.length, { interval: 5 }).toBe(2);
    seen.push(live());
    return DONE;
  });
  const before = bench.say("The first.");
  await bench.completes();
  const [carried, taken] = bench.delivered();
  expect(carried?.messages).toEqual([before.id]);
  expect(seen).toEqual([
    [before.id],
    [before.id, ...(taken?.messages ?? ["none"])],
  ]);
  expect(live()).toBeUndefined();
});

describe("a message during a turn that does not take it", () => {
  it("is offered again while the turn runs, and once taken not sent after it", async () => {
    // The first time the agent does not have its prompt yet.
    const bench: Bench = new Bench(
      async (turn, took) => {
        if (first(turn)) {
          bench.say();
          await took(1);
        }
        return DONE;
      },
      (n) => n > 1,
    );
    await bench.completes();
    expect(bench.handed).toHaveLength(2);
    expect(bench.turns().map(([, carries]) => carries)).toEqual([false, false]);
    expect(bench.delivered()).toHaveLength(1);
  });

  it("goes by the earlier rule: one more turn in the visit, with the words in front", async () => {
    const bench: Bench = new Bench(
      async (turn) => {
        if (first(turn) && !turn.prompt.startsWith(INTRO)) {
          bench.say();
          await expect
            .poll(() => bench.handed.length, { timeout: 10_000, interval: 5 })
            .toBeGreaterThan(0);
        }
        return DONE;
      },
      () => false,
    );
    await bench.completes();
    expect(bench.turns()).toEqual([
      ["implement", false],
      ["implement", true],
      ["polish", false],
    ]);
    const [payload, ...more] = bench.delivered();
    expect(more).toEqual([]);
    expect(payload).not.toHaveProperty("duringTurnAt");
  });

  it("goes by the earlier rule when the agent says the turn was cancelled after it", async () => {
    const bench: Bench = new Bench(async (turn, took) => {
      if (!first(turn) || turn.prompt.startsWith(INTRO)) return DONE;
      bench.say();
      await took(1);
      return { ...DONE, stopReason: "cancelled" };
    });
    await bench.completes();
    expect(bench.turns().slice(0, 2)).toEqual([
      ["implement", false],
      ["implement", true],
    ]);
    expect(bench.delivered()).toHaveLength(1);
  });

  it("goes in front of the worker's next turn when the agent took it too late to read it", async () => {
    let early: string | undefined;
    let late: string | undefined;
    const bench: Bench = new Bench(async (turn, took) => {
      if (!first(turn) || turn.prompt.startsWith(INTRO)) return DONE;
      early = bench.say("In time.").id;
      await took(1);
      late = bench.say("Too late.").id;
      await took(2);
      return { ...DONE, unreadMessages: 1 };
    });
    await bench.completes();
    expect(bench.turns()).toEqual([
      ["implement", false],
      ["implement", true],
      ["polish", false],
    ]);
    const again = bench.calls[1]?.prompt;
    expect(again?.startsWith(`${INTRO}Too late.\n`)).toBe(true);
    expect(again).not.toContain("In time.");
    expect(
      bench.delivered().map((p) => [p.messages, p.duringTurnAt !== undefined]),
    ).toEqual([
      [[early], true],
      [[late], false],
    ]);
  });

  it("is not handed to another worker's turn", async () => {
    const bench: Bench = new Bench(async (turn, took) => {
      if (first(turn)) {
        bench.say("For the foreman.", "foreman");
        bench.say();
        await took(1);
      }
      return DONE;
    });
    await bench.completes();
    expect(bench.handed).toHaveLength(1);
    expect(bench.handed[0]).not.toContain("For the foreman.");
    expect(bench.delivered()).toHaveLength(1);
  });
});

it("a runner that dies after the agent took a message and before the commit sends it again, and it counts once", async () => {
  let died = false;
  const bench: Bench = new Bench(async (turn, took) => {
    if (!first(turn) || died) return DONE;
    bench.say();
    await took(1);
    died = true;
    return { ...DONE, crash: true };
  });
  await expect(bench.executor.run(bench.taskId)).rejects.toThrow("crashed");
  expect(bench.delivered()).toEqual([]);
  bench.restart();
  await bench.completes();
  // The turn that died is asked again with the words in its prompt, and handed nothing.
  expect(bench.turns()).toEqual([
    ["implement", false],
    ["implement", true],
    ["polish", false],
  ]);
  expect(bench.handed).toHaveLength(1);
  const [payload, ...more] = bench.delivered();
  expect(more).toEqual([]);
  expect(payload).not.toHaveProperty("duringTurnAt");
});
