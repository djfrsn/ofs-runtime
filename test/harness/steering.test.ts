/**
 * A message into a turn that is running (docs/harness.md, "A message during a turn"), on the
 * scripted agent, a real process: the turn stays one turn, whatever the agent was doing when the
 * message came, and the driver knows of each message whether the agent took it.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, type TestContext } from "vitest";
import type { PausableLimits } from "../../src/exec/work.js";
import {
  builtinAdapters,
  resolveAdapters,
} from "../../src/harness/adapters.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import { TurnSteering } from "../../src/harness/steering.js";
import type { Steer } from "../../src/model/steer.js";
import type { TurnRequest } from "../../src/model/types.js";
import { makeDriver, newKey, shared, state, work } from "./driver-kit.js";
import { mockAdapter, turn } from "./helpers.js";

const WORDS = "Keep the old flag.";

/** A driver whose agent takes messages, as `mode` says (`fixtures/mock-steer.ts`). */
const steerable = (
  test: TestContext,
  mode = "1",
  onEvent?: (event: HarnessEvent) => void,
) =>
  makeDriver(
    test,
    mockAdapter(state.dir, {}, { MOCK_STEER: mode }),
    onEvent && { onEvent },
  );

/** Hands `WORDS` over until the agent takes them: it may not have its prompt yet. */
async function untilTaken(steer: Steer): Promise<void> {
  while (!(await steer(WORDS))) await new Promise((r) => setTimeout(r, 5));
}

/** A turn that is sent `WORDS` as soon as its agent takes them. */
const told = (prompt: string, more: Partial<TurnRequest> = {}): TurnRequest =>
  turn(work.dir, prompt, {
    sessionKey: newKey(),
    onSteerable: (steer) => void untilTaken(steer),
    ...more,
  });

describe("a message during a turn", () => {
  it("is taken in when the running tool call ends, and the turn is one turn with its usage once", async (test) => {
    const driver = steerable(test);
    const result = await driver.runTurn(told("@steered tool"));
    expect(result.text).toBe(`HEARD:${WORDS}\n`);
    expect(result.stopReason).toBe("end_turn");
    expect(result.toolCalls).toMatchObject([{ status: "completed" }]);
    // What the agent reports for one prompt, and one turn's share of the session's cost.
    expect(result.usage).toMatchObject({
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 0.01,
    });
  });

  it("that comes after the last tool call is heard before the turn ends", async (test) => {
    const result = await steerable(test).runTurn(told("@steered after"));
    expect(result.text).toBe(`FIRST REPLY\nHEARD:${WORDS}\n`);
    expect(result.usage).toMatchObject({ inputTokens: 10, costUsd: 0.01 });
  });

  it("is held while a permission request is open, and heard once that is answered", async (test) => {
    let steer: Steer | undefined;
    const driver = steerable(test, "1", ({ type }) => {
      // The policy is answering the request: the agent has no answer yet.
      if (type === "permission") void steer?.(WORDS);
    });
    const result = await driver.runTurn(
      told("@steered permission", {
        onSteerable: (given) => {
          steer = given;
        },
      }),
    );
    expect(result.text).toBe(`HELD:true\nHEARD:${WORDS}\n`);
    expect(result.toolCalls).toMatchObject([{ permission: "allowed" }]);
  });

  it("gives a turn that may not change files no right to", async (test) => {
    const driver = steerable(test);
    const edit = "@steered tool edit notes.md";
    const free = await driver.runTurn(told(edit));
    expect(free.text).toContain("ALLOWED");
    for (const kind of ["review", "readOnly", "deliver"] as const) {
      const held = await driver.runTurn(told(edit, { [kind]: true }));
      expect(held.text, kind).toContain(`HEARD:${WORDS}`);
      expect(held.text, kind).toContain("DENIED");
    }
  });

  it("does not start the turn's limit again", async (test) => {
    let heardAt: number | undefined;
    const driver = steerable(test, "1", ({ type }) => {
      if (type === "text") heardAt ??= Date.now();
    });
    // Charged only from when the message was heard: how long that takes is up to the machine.
    const limits: PausableLimits = {
      stallMs: 60_000,
      maxMs: 100,
      paused: (since) => (heardAt ?? Date.now()) - since,
    };
    await expect(
      driver.runTurn(told("@steered hang", { limits })),
    ).rejects.toMatchObject({ code: "timeout", cut: { limit: "max" } });
    expect(heardAt).toBeDefined();
  });
});

/** What the agents that take a message during a turn report of their model calls, by their presets. */
const KINDS = Object.entries(builtinAdapters()).flatMap(
  ([name, { capabilities, ways }]) =>
    capabilities.steering ? [{ name, ways }] : [],
);

describe.for(KINDS)("a message $name took", ({ ways }) => {
  /** The scripted agent, whose reports are like that agent's. */
  const like = (test: TestContext) =>
    makeDriver(
      test,
      mockAdapter(state.dir, ways === undefined ? {} : { ways }, {
        MOCK_STEER: "1",
        MOCK_STEER_LIKE: ways?.callEnds ?? "",
      }),
    );

  it("during its last reply, after which the turn ended, counts as not read", async (test) => {
    const result = await like(test).runTurn(told("@steered late"));
    expect(result.text.replaceAll("\n", "")).toBe("FIRST REPLYTHE REST");
    expect(result.stopReason).toBe("end_turn");
    expect(result.unreadMessages).toBe(1);
  });

  it.for(["tool", "after"])(
    "and went on after counts as read (%s)",
    async (when, test) => {
      const result = await like(test).runTurn(told(`@steered ${when}`));
      expect(result.text).toContain(`HEARD:${WORDS}`);
      expect(result).not.toHaveProperty("unreadMessages");
    },
  );
});

describe("a message the running turn does not take", () => {
  it("is refused when the agent has no turn to put it in, and when the turn is over", async (test) => {
    const go = path.join(work.dir, "go");
    let steer: Steer | undefined;
    const taken: boolean[] = [];
    const running = steerable(test).runTurn(
      told(`@until ${go}\n@echo`, {
        onSteerable: (given) => {
          steer = given;
          void given(WORDS).then((took) => {
            taken.push(took);
            writeFileSync(go, "");
          });
        },
      }),
    );
    expect((await running).text).not.toContain(WORDS);
    taken.push((await steer?.(WORDS)) ?? true);
    expect(taken).toEqual([false, false]);
  });

  it("has the turn cancelled that an agent starts with it by itself", async (test) => {
    const go = path.join(work.dir, "go-on");
    const over = path.join(state.dir, "own-turn-over");
    let taken: boolean | undefined;
    await steerable(test, "starts").runTurn(
      told(`@until ${go}\n@echo`, {
        onSteerable: (steer) =>
          void steer(WORDS).then((took) => {
            taken = took;
            writeFileSync(go, "");
          }),
      }),
    );
    expect(taken).toBe(false);
    await expect.poll(() => existsSync(over)).toBe(true);
  });

  // With an error, or with `failed` as its answer (Codex).
  it.for(["refuses", "fails"])(
    "is not offered again to an agent that %s the request, and the turn goes on",
    async (mode, test) => {
      const go = path.join(work.dir, `go-${mode}`);
      const taken: boolean[] = [];
      const result = await steerable(test, mode).runTurn(
        told(`@until ${go}\n@echo`, {
          onSteerable: (steer) =>
            void steer(WORDS).then(async (took) => {
              taken.push(took, await steer(WORDS));
              writeFileSync(go, "");
            }),
        }),
      );
      expect(taken).toEqual([false, false]);
      // The agent heard of the first message only.
      const asked = path.join(state.dir, `asked-${mode}`);
      expect(readFileSync(asked, "utf8")).toBe("asked\n");
      expect(result.stopReason).toBe("end_turn");
    },
  );

  it("counts as not taken when the agent never says, and holds the turn's end no longer than the grace", async () => {
    let asked = 0;
    const never = () => {
      asked += 1;
      return new Promise<boolean>(() => undefined);
    };
    const steering = new TurnSteering(
      { process: { canSteer: true, steer: never }, sessionId: "session" },
      mockAdapter(state.dir),
      20,
    );
    let answer: Promise<boolean> | undefined;
    const request = told("@echo", {
      onSteerable: (steer) => {
        answer = steer(WORDS);
      },
    });
    steering.offer(request);
    await steering.end();
    expect(await answer).toBe(false);
    expect(asked).toBe(1);
  });
});

describe("whether an agent takes a message during a turn", () => {
  it("needs both the adapter's word and the agent's", async (test) => {
    const offered: string[] = [];
    const asked = (name: string) =>
      told("@echo", { onSteerable: () => void offered.push(name) });
    // The agent does not say so: an older version of one whose adapter declares it.
    await shared.runTurn(asked("silent agent"));
    const { capabilities } = mockAdapter(state.dir);
    const undeclared = mockAdapter(
      state.dir,
      { capabilities: { ...capabilities, steering: false } },
      { MOCK_STEER: "1" },
    );
    await makeDriver(test, undeclared).runTurn(asked("undeclared"));
    expect(offered).toEqual([]);
    await steerable(test).runTurn(asked("both"));
    expect(offered).toEqual(["both"]);
  });

  it("is declared by the presets that were seen to take one, and is no setting of the machine config", () => {
    // Antigravity has no `_session/steering` (docs/harness.md, "Antigravity").
    for (const [name, adapter] of Object.entries(builtinAdapters()))
      expect(adapter.capabilities.steering, name).toBe(name !== "antigravity");
    const { adapters, diagnostics } = resolveAdapters({
      "claude-code": { args: ["other.js"] },
      own: { command: "own-agent" },
    });
    expect(diagnostics).toEqual([]);
    expect(adapters["claude-code"]?.capabilities.steering).toBe(true);
    expect(adapters["own"]?.capabilities.steering).toBe(false);
    const set = { codex: { capabilities: { steering: false } } };
    expect(resolveAdapters(set).diagnostics[0]?.code).toBe("adapters/invalid");
  });
});
