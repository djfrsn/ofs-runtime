/**
 * The limits of a turn as the executor hands them to the driver (`x-ofs.turn`, the factory
 * default, the built-in default), and what bounds a turn that is cut again and again.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Executor, MAX_TURN_CUTS } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { HarnessError } from "../../src/harness/errors.js";
import { TurnCut } from "../../src/model/turn-cut.js";
import type {
  AgentDriver,
  EffectiveFactory,
  JsonObject,
  TurnKind,
  TurnRequest,
  TurnResult,
} from "../../src/model/types.js";
import {
  makeFactory,
  useTempHome,
  type FactorySpec,
  type StageSpec,
} from "./helpers.js";

const ctx = useTempHome();

/** foreman: start chooses between two stages; `work` has a conditional gate, so a gate turn runs. */
function factoryWith(
  factoryX: JsonObject | undefined,
  stageX: JsonObject | undefined,
): EffectiveFactory {
  const work: StageSpec = {
    worker: "foreman",
    prompt: "Do the work.",
    to: "end",
    gates: {
      sure: {
        when: "The work changed anything risky.",
        prompt: "Risky?",
        outputs: "Free text.",
      },
    },
  };
  if (stageX) work.x = stageX;
  const spec: FactorySpec = {
    name: "limits",
    root: join(ctx.home, "checkouts", "limits"),
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: [
        { to: "work", when: "The request asks for work." },
        { to: "skip", when: "The request asks for nothing." },
      ],
      stages: {
        work,
        skip: { worker: "foreman", prompt: "Do nothing.", to: "end" },
      },
    },
  };
  if (factoryX) spec.x = factoryX;
  return makeFactory(spec);
}

const script = scriptTable([
  { kind: "edge", reply: reply.edge(1) },
  { kind: "gate", reply: reply.gate(false) },
  { kind: "stage", reply: reply.done({ done: true }) },
]);

/** Runs the whole task and reports the limits the driver was given for each kind of turn. */
async function limitsOf(
  factoryX: JsonObject | undefined,
  stageX: JsonObject | undefined,
): Promise<(kind: TurnKind) => TurnRequest["limits"]> {
  const factory = factoryWith(factoryX, stageX);
  const store = Store.open(factory);
  const agent = new FakeAgent(script);
  const executor = new Executor({ factory, store, driver: agent });
  const task = executor.createTask("Do the work.");
  expect((await executor.run(task.id)).status).toBe("completed");
  store.close();
  return (kind) => agent.calls.find((call) => call.kind === kind)?.limits;
}

describe("turn limits from x-ofs", () => {
  it("defaults to the stall limit of 1800 s and no limit on wall time", async () => {
    const limits = await limitsOf(undefined, undefined);
    expect(limits("stage")).toEqual({ stallMs: 1_800_000 });
    expect(limits("edge")).toEqual({ stallMs: 1_800_000 });
    expect(limits("gate")).toEqual({ stallMs: 1_800_000 });
  });

  it("takes the stage's x-ofs.turn over the factory default, key by key", async () => {
    const limits = await limitsOf(
      { defaults: { turn: { stallSeconds: 300, maxSeconds: 900 } } },
      { turn: { stallSeconds: 120 } },
    );
    expect(limits("stage")).toEqual({ stallMs: 120_000, maxMs: 900_000 });
    // An edge choice and a gate decision belong to no stage: the factory default applies.
    expect(limits("edge")).toEqual({ stallMs: 300_000, maxMs: 900_000 });
    expect(limits("gate")).toEqual({ stallMs: 300_000, maxMs: 900_000 });
  });

  it("gives a stage the factory default when it sets no turn of its own", async () => {
    const limits = await limitsOf(
      { defaults: { turn: { stallSeconds: 600 } } },
      { maxAttempts: 1 },
    );
    expect(limits("stage")).toEqual({ stallMs: 600_000 });
  });

  /** Runs a factory `ofs validate` would have rejected, to show the reader refuses it too. */
  async function failureOf(
    factoryX: JsonObject | undefined,
    stageX: JsonObject | undefined,
  ): Promise<string | undefined> {
    const factory = factoryWith(factoryX, stageX);
    const store = Store.open(factory);
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(script),
    });
    const task = executor.createTask("Do the work.");
    const outcome = await executor.run(task.id);
    expect(outcome.status).toBe("failed");
    store.close();
    return outcome.failureReason;
  }

  it("refuses a stage whose maxSeconds is below the stall limit in effect", async () => {
    const reason = await failureOf(
      { defaults: { turn: { stallSeconds: 600 } } },
      { turn: { maxSeconds: 300 } },
    );
    expect(reason).toContain("must not be below the stall limit");
  });

  it("refuses a stage whose maxSeconds is below an inherited stall limit", async () => {
    // The stall limit in effect is the factory's: a stage that lowers only its maximum under it.
    const reason = await failureOf(
      { defaults: { turn: { stallSeconds: 1200, maxSeconds: 1800 } } },
      { turn: { maxSeconds: 600 } },
    );
    expect(reason).toContain("must not be below the stall limit");
  });

  it("refuses a limit written with no value instead of inheriting one", async () => {
    const reason = await failureOf(undefined, { turn: { stallSeconds: null } });
    expect(reason).toContain("must be a whole number of seconds");
  });
});

const CUT = new TurnCut(
  "stall",
  120,
  new Date(0).toISOString(),
  'tool call "npm test" (execute)',
);

/**
 * A driver that cuts a turn by the stall limit, as a silent agent's would be: every turn, or
 * only the call numbers given, the others going to `inner`.
 */
class CutAgent implements AgentDriver {
  calls = 0;
  private readonly cut: Set<number> | undefined;
  private readonly inner: AgentDriver | undefined;

  constructor(cut?: Set<number>, inner?: AgentDriver) {
    this.cut = cut;
    this.inner = inner;
  }

  async runTurn(request: TurnRequest): Promise<TurnResult> {
    this.calls += 1;
    if (this.cut && this.inner && !this.cut.has(this.calls))
      return this.inner.runTurn(request);
    throw new HarnessError(
      "timeout",
      "fake",
      `Agent \`fake\` showed no activity for 120 s (${request.meta.stage ?? "?"}).`,
      { cut: CUT },
    );
  }

  async close(): Promise<void> {}
}

/** One stage, reached by a single edge, so the first turn of the task is the stage's own. */
function oneStageFactory(): EffectiveFactory {
  return makeFactory({
    name: "cuts",
    root: join(ctx.home, "checkouts", "cuts"),
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: {
        work: {
          worker: "foreman",
          prompt: "Do the work.",
          to: "end",
          x: { turn: { stallSeconds: 120 } },
        },
      },
    },
  });
}

describe("a turn cut again and again", () => {
  it(`fails the task after ${MAX_TURN_CUTS} cuts in a row of one stage visit`, async () => {
    const factory = oneStageFactory();
    const store = Store.open(factory);
    const agent = new CutAgent();
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask("Do the work.");
    // Each `run` is cut and rethrows; the position is unchanged, so the same turn is asked again.
    for (let i = 0; i < MAX_TURN_CUTS; i += 1)
      await expect(executor.run(task.id)).rejects.toThrow("no activity");
    expect(agent.calls).toBe(MAX_TURN_CUTS);
    const outcome = executor.outcome(task.id);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toMatch(
      /stage work had 3 turns cut in a row in visit 1/,
    );
    expect(outcome.failureReason).toContain("x-ofs.turn.stallSeconds 120 s");
    const cut = store
      .events(task.id)
      .filter((e) => e.type === "error")
      .at(-1);
    expect(cut?.type === "error" && cut.payload.cut).toEqual({
      limit: "stall",
      limitSeconds: 120,
      lastActivityAt: new Date(0).toISOString(),
      lastActivity: 'tool call "npm test" (execute)',
      stage: "work",
      visit: 1,
    });
    store.close();
  });

  it("counts only cuts in a row: a turn that completed starts the count again", async () => {
    const factory = oneStageFactory();
    const store = Store.open(factory);
    // The third turn returns, badly (no result block): a rejection, so the stage is asked again.
    const inner = new FakeAgent(() => ({ raw: "still working" }));
    const agent = new CutAgent(new Set([1, 2, 4, 5, 6]), inner);
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask("Do the work.");
    const cuts = async (): Promise<void> => {
      await expect(executor.run(task.id)).rejects.toThrow("no activity");
    };
    await cuts(); // 1
    await cuts(); // 2
    await cuts(); // 3 returns and is rejected, then 4 is cut, in the same run
    await cuts(); // 5
    // Two cuts since the turn that completed: the task is still running, not failed.
    expect(agent.calls).toBe(5);
    expect(executor.outcome(task.id).status).toBe("running");
    await cuts(); // 6: the third in a row
    const outcome = executor.outcome(task.id);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toMatch(
      /stage work had 3 turns cut in a row in visit 1/,
    );
    store.close();
  });
});
