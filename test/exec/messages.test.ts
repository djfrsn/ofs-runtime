/**
 * A person's message to a running task (docs/execution.md, "A person's message to a running
 * task"), with the scripted agent: which prompt carries it, the extra turn when it arrives before
 * a stage's result is accepted, and one delivery after a crash.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { JsonObject, TurnRequest } from "../../src/model/types.js";
import type { EventOf, OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import {
  FakeAgent,
  reply,
  scriptTable,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import { writeMessage } from "../../src/exec/message-send.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const WORDS = 'Keep the old flag too.\n\n  - "quiet" stays; `-q` as well\n';
const INTRO =
  "# A message from a person\n\nA person wrote this to you while the task runs:\n\n";
const HUMAN = { by: "human", channel: "cli", interactive: true };

/**
 * foreman -> implement (builder; gate `clarify` it may ask for, and `ship` when `gated`)
 *         -> polish (builder) -> end.
 */
function factoryOf(options: {
  gated?: boolean;
  implement?: JsonObject;
  polish?: JsonObject;
}) {
  const clarify = {
    when: "The request is ambiguous.",
    prompt: "A decision is needed.",
    outputs: "Free text.",
  };
  const ship = { prompt: "Ship it?", outputs: "Free text." };
  return makeFactory({
    name: "messages",
    root: join(ctx.home, "checkouts", "messages"),
    workers: { foreman: { role: "foreman" }, builder: {} },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "builder",
          outputs: "A summary.",
          x: options.implement ?? {},
          gates: options.gated === true ? { clarify, ship } : { clarify },
          to: "polish",
        },
        polish: {
          worker: "builder",
          outputs: "A summary.",
          x: options.polish ?? {},
          to: "end",
        },
      },
    },
  });
}

/** Implement and polish are done at once, and the gate `clarify` stays closed. */
const BASE: FakeRule[] = [
  { kind: "stage", stage: "implement", reply: reply.done({ summary: "v1" }) },
  {
    kind: "stage",
    stage: "polish",
    reply: reply.done({ summary: "polished" }),
  },
  { kind: "gate", gate: "clarify", reply: reply.gate(false) },
];

/** One task, its store and its agent; `restart` opens them again as another process would. */
class Bench {
  private offset = 0;
  private readonly factory: ReturnType<typeof factoryOf>;
  private readonly rules: FakeRule[];
  readonly calls: TurnRequest[] = [];
  store: Store;
  executor: Executor;
  taskId: string;
  /** Called after each committed step. */
  onStep: (step: string) => void = () => {};

  constructor(factory: ReturnType<typeof factoryOf>, rules: FakeRule[] = []) {
    this.factory = factory;
    this.rules = [...rules, ...BASE];
    this.store = this.open();
    this.executor = this.make();
    this.taskId = this.executor.createTask("Add a quiet mode.").id;
  }

  private open(): Store {
    return Store.open(this.factory, { now: () => Date.now() + this.offset });
  }

  private make(): Executor {
    const agent = new FakeAgent(scriptTable(this.rules), {
      sessions: this.store.sessions,
    });
    return new Executor({
      factory: this.factory,
      store: this.store,
      driver: {
        runTurn: (request) => {
          this.calls.push(request);
          return agent.runTurn(request);
        },
        close: () => agent.close(),
      },
      onStep: ({ step }) => this.onStep(step),
    });
  }

  /** The state after the process died: its lease has run out and another one opens the log. */
  restart(): Executor {
    this.store.close();
    this.offset += 10 * 60_000;
    this.store = this.open();
    this.executor = this.make();
    return this.executor;
  }

  say(text = WORDS, to?: string) {
    const message = to === undefined ? { text } : { text, to };
    return writeMessage(this.store, this.taskId, message, HUMAN);
  }

  events(): OfsEvent[] {
    return this.store.events(this.taskId);
  }

  delivered(): EventOf<"message.delivered">[] {
    return this.store.eventsOf(this.taskId, ["message.delivered"]);
  }

  /** The stage turns asked for, each with whether its prompt carries the words. */
  turns(): Array<[string, number, number, boolean]> {
    return this.calls
      .filter((c) => c.kind === "stage")
      .map((c) => [
        c.meta.stage ?? "",
        c.meta.visit ?? 0,
        c.meta.attempt ?? 0,
        c.prompt.startsWith(`${INTRO}${WORDS}\n\n---\n\n`),
      ]);
  }

  /** The state in the store is the one its log gives. */
  expectRebuilds(): void {
    expect(rebuildTaskState(this.events())).toEqual(
      this.store.taskState(this.taskId),
    );
  }
}

/** Sends the message at its first call only; a rule calls it from inside a turn. */
function sendingOnce(bench: () => Bench): () => void {
  let sent = false;
  return () => {
    if (sent) return;
    sent = true;
    bench().say();
  };
}

describe("a message between turns", () => {
  it("is in front of the runtime's next prompt to that worker, word for word and once", async () => {
    const bench = new Bench(factoryOf({ gated: true }));
    expect((await bench.executor.run(bench.taskId)).status).toBe(
      "waiting_gate",
    );
    const sent = bench.say();
    expect(sent.worker).toBe("builder");
    expect(bench.delivered()).toEqual([]);

    const { outcome } = await drive(bench.executor, bench.taskId, [
      { gate: "ship", text: "yes" },
    ]);
    expect(outcome.status).toBe("completed");
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["polish", 1, 1, true],
    ]);
    // The runtime's own prompt follows whole.
    expect(bench.calls.at(-1)?.prompt).toContain("Do the polish work.");
    expect(bench.delivered().map((e) => e.payload)).toEqual([
      { messages: [sent.id], sessionKey: sent.sessionKey },
    ]);
    bench.expectRebuilds();
  });

  it("is in front of the prompt that brings a requested gate's answer", async () => {
    const bench = new Bench(factoryOf({}), [
      {
        kind: "stage",
        stage: "implement",
        reply: (t) =>
          t.meta.gate === "clarify"
            ? reply.done({ summary: "v2" })
            : reply.needsGate("clarify", "Which flag?"),
      },
    ]);
    await bench.executor.run(bench.taskId);
    bench.say();
    await drive(bench.executor, bench.taskId, [
      { gate: "clarify", text: "Both flags." },
    ]);
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["implement", 1, 1, true],
      ["polish", 1, 1, false],
    ]);
    expect(bench.calls.filter((c) => c.kind === "stage")[1]?.prompt).toContain(
      "Both flags.",
    );
  });

  it("keeps the order of several messages and gives them in one prompt", async () => {
    const bench = new Bench(factoryOf({ gated: true }));
    await bench.executor.run(bench.taskId);
    const ids = [bench.say("First.").id, bench.say("Second.").id];
    await drive(bench.executor, bench.taskId, [{ gate: "ship", text: "yes" }]);
    expect(
      bench.calls
        .at(-1)
        ?.prompt.startsWith(`${INTRO}First.\n\n---\n\nSecond.\n\n---\n\n`),
    ).toBe(true);
    expect(bench.delivered().map((e) => e.payload.messages)).toEqual([ids]);
  });

  it("waits for the worker it names, not for another worker's turn", async () => {
    const bench = new Bench(factoryOf({ gated: true }));
    await bench.executor.run(bench.taskId);
    bench.say(WORDS, "foreman");
    await drive(bench.executor, bench.taskId, [{ gate: "ship", text: "yes" }]);
    expect(bench.turns().map((t) => t[3])).toEqual([false, false]);
    expect(bench.delivered()).toEqual([]);
  });
});

describe("a message during a turn", () => {
  it("causes one more turn in the same visit before the stage's result is accepted", async () => {
    const send = sendingOnce(() => bench);
    const bench: Bench = new Bench(factoryOf({}), [
      {
        kind: "stage",
        stage: "implement",
        reply: (t) => {
          const first = !t.prompt.startsWith(INTRO);
          send();
          return reply.done({ summary: first ? "without" : "with the flag" });
        },
      },
    ]);
    expect((await bench.executor.run(bench.taskId)).status).toBe("completed");
    // The same visit and attempt: the message uses none of the stage's attempts.
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["implement", 1, 1, true],
      ["polish", 1, 1, false],
    ]);
    const events = bench.events();
    const accepted = events.flatMap((e) =>
      e.type === "output.accepted" && e.stage === "implement" ? [e] : [],
    );
    expect(accepted.map((e) => e.payload.outputs)).toEqual([
      { summary: "with the flag" },
    ]);
    expect(
      events.findIndex((e) => e.type === "message.delivered"),
    ).toBeLessThan(events.findIndex((e) => e.type === "output.accepted"));
    expect(events.some((e) => e.type === "output.rejected")).toBe(false);
    expect(bench.delivered()).toHaveLength(1);
    bench.expectRebuilds();
  });

  it("is heard before an unusable reply fails the stage", async () => {
    const send = sendingOnce(() => bench);
    const bench: Bench = new Bench(
      factoryOf({ implement: { maxAttempts: 1 } }),
      [
        {
          kind: "stage",
          stage: "implement",
          reply: (t) => {
            if (t.prompt.startsWith(INTRO))
              return reply.done({ summary: "ok" });
            send();
            return reply.raw("I stopped here.");
          },
        },
      ],
    );
    expect((await bench.executor.run(bench.taskId)).status).toBe("completed");
    expect(bench.turns().slice(0, 2)).toEqual([
      ["implement", 1, 1, false],
      ["implement", 1, 1, true],
    ]);
  });

  it("is heard before a check runs, when it was written after the turn", async () => {
    const bench = new Bench(
      factoryOf({
        implement: {
          checks: [{ name: "ok", run: "node --version" }],
        },
      }),
    );
    let sent = false;
    bench.onStep = (step) => {
      if (sent || step !== "turn") return;
      sent = true;
      bench.say();
    };
    expect((await bench.executor.run(bench.taskId)).status).toBe("completed");
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["implement", 1, 1, true],
      ["polish", 1, 1, false],
    ]);
    // The check ran once, on the work done after the message.
    expect(bench.events().filter((e) => e.type === "check.ran")).toHaveLength(
      1,
    );
  });
});

describe("a message and a conversation of its own per visit", () => {
  it("reaches the worker's next conversation when the one it was sent to has ended", async () => {
    const fresh = { session: "fresh" };
    const bench = new Bench(
      factoryOf({ gated: true, implement: fresh, polish: fresh }),
    );
    await bench.executor.run(bench.taskId);
    const sent = bench.say();
    await drive(bench.executor, bench.taskId, [{ gate: "ship", text: "yes" }]);
    const next = `${bench.taskId}:builder:polish@1`;
    expect(sent.sessionKey).not.toBe(next);
    expect(bench.delivered().map((e) => e.payload)).toEqual([
      { messages: [sent.id], sessionKey: next },
    ]);
    expect(bench.turns().at(-1)).toEqual(["polish", 1, 1, true]);
  });
});

describe("a restart", () => {
  it("delivers a message once that was logged before it", async () => {
    const bench = new Bench(factoryOf({ gated: true }));
    await bench.executor.run(bench.taskId);
    bench.say();
    await drive(bench.restart(), bench.taskId, [{ gate: "ship", text: "yes" }]);
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["polish", 1, 1, true],
    ]);
    expect(bench.delivered()).toHaveLength(1);
  });

  it("gives it again when the turn that carried it died, and counts one delivery", async () => {
    let died = false;
    const bench = new Bench(factoryOf({ gated: true }), [
      {
        kind: "stage",
        stage: "polish",
        reply: () => {
          if (died) return reply.done({ summary: "polished" });
          died = true;
          return { ...reply.done({ summary: "lost" }), crash: true };
        },
      },
    ]);
    await bench.executor.run(bench.taskId);
    bench.say();
    const { outcome } = await drive(
      bench.executor,
      bench.taskId,
      [{ gate: "ship", text: "yes" }],
      () => bench.restart(),
    );
    expect(outcome.status).toBe("completed");
    // The turn that died was never committed, so the same turn is asked again, words and all.
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["polish", 1, 1, true],
      ["polish", 1, 1, true],
    ]);
    expect(bench.delivered()).toHaveLength(1);
    bench.expectRebuilds();
  });

  it("keeps the extra turn when it comes between a turn and that extra turn", async () => {
    const send = sendingOnce(() => bench);
    const bench: Bench = new Bench(factoryOf({}), [
      {
        kind: "stage",
        stage: "implement",
        reply: () => {
          send();
          return reply.done({ summary: "v1" });
        },
      },
    ]);
    const steps: string[] = [];
    bench.onStep = (step) => {
      steps.push(step);
      if (step === "message") throw new Error("stop here");
    };
    // The process ends right after it committed that the message comes first.
    await expect(bench.executor.run(bench.taskId)).rejects.toThrow("stop here");
    expect(steps.at(-1)).toBe("message");
    expect(bench.delivered()).toEqual([]);
    bench.onStep = () => {};
    expect((await bench.restart().run(bench.taskId)).status).toBe("completed");
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["implement", 1, 1, true],
      ["polish", 1, 1, false],
    ]);
    expect(bench.delivered()).toHaveLength(1);
  });
});

describe("a message nobody can get", () => {
  it("is refused for a task that ended, without words, and with no worker to choose", async () => {
    const bench = new Bench(factoryOf({}));
    expect(() => bench.say()).toThrow(/name the worker .* with --to <worker>/);
    expect(() => bench.say("  \n", "builder")).toThrow("a message needs words");
    expect((await bench.executor.run(bench.taskId)).status).toBe("completed");
    expect(() => bench.say()).toThrow(/is already completed/);
    expect(bench.store.eventsOf(bench.taskId, ["message.sent"])).toEqual([]);
  });

  it("sent to a worker before its first stage, is in its first prompt", async () => {
    const bench = new Bench(factoryOf({}));
    bench.say(WORDS, "builder");
    await bench.executor.run(bench.taskId);
    expect(bench.turns()[0]).toEqual(["implement", 1, 1, true]);
  });
});

describe("a message while the last check runs", () => {
  it("causes one more turn before the result is accepted", async () => {
    // The check says it runs by writing `started`, and passes once `go` is there.
    const script = [
      'import { existsSync, writeFileSync } from "node:fs";',
      'writeFileSync("started", "");',
      "const end = Date.now() + 20000;",
      'while (!existsSync("go") && Date.now() < end)',
      "  await new Promise((r) => setTimeout(r, 10));",
      'process.exitCode = existsSync("go") ? 0 : 1;',
    ].join("\n");
    const bench = new Bench(
      factoryOf({
        implement: { checks: [{ run: "node wait.mjs", findings: true }] },
      }),
      [
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done(
            { summary: "v1" },
            { files: { "wait.mjs": script } },
          ),
        },
      ],
    );
    const running = bench.executor.run(bench.taskId);
    const cwd = () => bench.calls[0]?.cwd ?? "";
    await expect
      .poll(() => cwd() !== "" && existsSync(join(cwd(), "started")), {
        timeout: 20_000,
        interval: 10,
      })
      .toBe(true);
    bench.say();
    writeFileSync(join(cwd(), "go"), "");
    expect((await running).status).toBe("completed");
    expect(bench.turns()).toEqual([
      ["implement", 1, 1, false],
      ["implement", 1, 1, true],
      ["polish", 1, 1, false],
    ]);
    const types = bench.events().map((e) => e.type);
    expect(types.indexOf("message.delivered")).toBeLessThan(
      types.indexOf("output.accepted"),
    );
    // Neither run of the check loses the event of its output to the message.
    expect(types.filter((t) => t === "findings.recorded")).toHaveLength(2);
  });
});
