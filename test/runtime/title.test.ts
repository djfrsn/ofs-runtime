/**
 * The title a model writes for a task nobody named (`src/runtime/title.ts`), with a fake agent:
 * who gets one, that the task's work neither waits for it nor fails with it, what the record says
 * of it, and that two processes, a stop and a crash leave one title or the derived one.
 */
import { existsSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import type { FakeReply, FakeRule } from "../../src/exec/fake-agent.js";
import { taskTimes } from "../../src/exec/times.js";
import { isTitleEvent } from "../../src/exec/title-log.js";
import { buildEvidence } from "../../src/measure/evidence.js";
import { startName, type StartName } from "../../src/exec/task-name.js";
import { HarnessError } from "../../src/harness/errors.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import type { TurnRequest } from "../../src/model/types.js";
import {
  updateConfig,
  type RegisteredFactory,
} from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { taskSummary } from "../../src/runtime/records.js";
import { renameTask } from "../../src/runtime/rename.js";
import { openRuntime, type Runtime } from "../../src/runtime/runtime.js";
import { runTask } from "../../src/runtime/run.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import {
  cli,
  closeBeforeRemoval,
  personEnv,
  sampleRules,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();
const REQUEST =
  "An issue of this repository was labelled factory. The login takes an expired token.";
const DERIVED = "An issue of this repository was labelled factory";
const TITLE = "Refuse an expired token at sign-in";
const PERSON = { kind: "person", name: "someone", via: "cli" } as const;

type TitleReply = (
  turn: TurnRequest,
  attempt: number,
) => FakeReply | Promise<FakeReply>;

const titled = (title: string, extra: FakeReply = {}): FakeReply => ({
  ...extra,
  result: { title },
});

/** A home with the sample factory, whose agent answers a title turn with `answer`. */
async function setUp(answer: TitleReply, rules: FakeRule[] = sampleRules()) {
  const home = temp("title-home");
  const env = personEnv({ OFS_HOME: home });
  delete env["OFS_CLAUDE_CODE_MODEL"];
  const dir = writeFactory(temp("title"), {
    name: "title-factory",
    repositories: [],
  });
  const { factory: entry } = await registerFactory(dir, { env });
  const calls: TurnRequest[] = [];
  const rest = scriptTable(rules);
  const open = (titles = true): Runtime => {
    const runtime = openRuntime({
      env,
      pollMs: 10,
      titles,
      driverFactory: ({ sessions }) =>
        new FakeAgent(
          (turn) => {
            calls.push(turn);
            return turn.kind === "title"
              ? answer(turn, turn.meta.attempt ?? 0)
              : rest(turn);
          },
          { sessions },
        ),
    });
    closeBeforeRemoval(() => runtime.close());
    return runtime;
  };
  const runtime = open();
  const { store, executor } = await runtime.prepare(entry);
  return {
    home,
    env,
    entry,
    runtime,
    open,
    store,
    executor,
    /** Named as a start without a name names it, unless other names are given. */
    create: (options: StartName = startName({ request: REQUEST })) =>
      executor.createTask(REQUEST, options).id,
    nameOf: (id: string) => nameIn(runtime, entry, id),
    titleTurns: () => calls.filter(({ kind }) => kind === "title"),
    typesOf: (id: string) =>
      store
        .eventsOf(id, ["turn.completed", "task.renamed", "title.failed"])
        .filter((e) => e.type !== "turn.completed" || e.worker === "title")
        .map(({ type }) => type),
  };
}

function nameIn(runtime: Runtime, entry: RegisteredFactory, id: string) {
  const store = runtime.store(entry);
  const task = store.getTask(id);
  return task && taskSummary(entry, task, store).name;
}

const drain = (runtime: Runtime) => runStartLoop(runtime, { drain: true });

describe("a task started without a name", () => {
  it("gets the title a model wrote, by one turn with nothing of the repository", async () => {
    const seen: string[][] = [];
    const s = await setUp((turn) => {
      seen.push(readdirSync(turn.cwd));
      return titled(`${TITLE}.`);
    });
    const id = s.create();
    const standsIn = () => {
      const task = s.store.getTask(id);
      return task && taskSummary(s.entry, task, s.store).standIn;
    };
    expect([s.nameOf(id), standsIn()]).toEqual([DERIVED, true]);
    await drain(s.runtime);
    expect([s.nameOf(id), standsIn()]).toEqual([TITLE, undefined]);
    expect(s.store.getTask(id)?.status).toBe("waiting_gate");
    const [turn] = s.titleTurns();
    expect(s.titleTurns()).toHaveLength(1);
    expect(seen).toEqual([[]]);
    expect(turn?.worker).toMatchObject({
      harness: { type: "claude-code", model: "claude-haiku-5-5" },
      secrets: [],
      mcpServers: {},
    });
    expect(turn?.prompt).toContain(REQUEST);
    expect(existsSync(turn?.cwd ?? "")).toBe(false);

    // Neither a further run nor another process asks again.
    await drain(s.open());
    expect(s.titleTurns()).toHaveLength(1);
  });

  it("gets it from ofs run too, while the run goes on", async () => {
    const s = await setUp(() => titled(TITLE));
    const id = s.create();
    const prepared = await s.runtime.prepare(s.entry);
    await runTask(s.runtime, prepared, id);
    await s.runtime.titlesWritten();
    expect(s.nameOf(id)).toBe(TITLE);
  });

  it("gets it while it waits for a slot: a title takes none", async () => {
    const s = await setUp(() => titled(TITLE));
    updateConfig(s.env, (config) => {
      config.limits.parallelRuns = 1;
    });
    const slot = s.runtime.machine.tryAcquireSlot({
      factoryId: s.entry.id,
      taskId: "t-other1",
      limit: 1,
    });
    expect(slot).toBeDefined();
    const id = s.create();
    const stop = new AbortController();
    const loop = runStartLoop(s.runtime, { signal: stop.signal });
    await vi.waitFor(() => expect(s.nameOf(id)).toBe(TITLE), 10_000);
    expect(s.store.getTask(id)?.status).toBe("queued");
    stop.abort();
    await loop;
    slot?.release();
  });

  it("is not asked about when the runtime was given another driver and no word of titles", async () => {
    const s = await setUp(() => titled(TITLE));
    const id = s.create();
    const runtime = openRuntime({
      env: s.env,
      pollMs: 10,
      driverFactory: () => new FakeAgent(scriptTable(sampleRules())),
    });
    closeBeforeRemoval(() => runtime.close());
    expect((await drain(runtime)).errors).toBe(0);
    expect(s.nameOf(id)).toBe(DERIVED);
  });
});

describe("a title a model leaves alone", () => {
  it.each([
    ["a person", { name: "Fix login" }],
    ["an issue", { item: { title: "Fix login", request: REQUEST } }],
  ])("is one that %s gave at the start", async (_, given) => {
    const s = await setUp(() => titled(TITLE));
    const id = s.create(startName({ request: REQUEST, ...given }));
    await drain(s.runtime);
    expect(s.titleTurns()).toEqual([]);
    expect(s.nameOf(id)).toBe("Fix login");
  });

  it.each([
    ["changed", "Mine"],
    ["taken away", ""],
  ])("is one a person %s before the task ran", async (_, name) => {
    const s = await setUp(() => titled(TITLE));
    const id = s.create();
    renameTask(s.runtime, id, name, { actor: PERSON });
    await drain(s.runtime);
    expect(s.titleTurns()).toEqual([]);
    expect(s.nameOf(id)).toBe(name === "" ? undefined : name);
  });

  it("is one a person changed while the model wrote", async () => {
    const s = await setUp(() => {
      renameTask(s.runtime, id, "Mine", { actor: PERSON });
      return titled(TITLE);
    });
    const id = s.create();
    await drain(s.runtime);
    expect(s.titleTurns()).toHaveLength(1);
    expect(s.nameOf(id)).toBe("Mine");
    expect(s.typesOf(id)).toEqual(["task.renamed", "turn.completed"]);
  });
});

describe("a model that is slow, fails or answers badly", () => {
  it("holds up nothing: the task is at its gate before the answer", async () => {
    const s = await setUp(async () => {
      await vi.waitFor(
        () => expect(s.store.getTask(id)?.status).toBe("waiting_gate"),
        10_000,
      );
      return titled(TITLE);
    });
    const id = s.create();
    await drain(s.runtime);
    expect(s.typesOf(id)).toEqual(["turn.completed", "task.renamed"]);
  });

  it.each([
    ["no block", { raw: "Here is a title: Fix login" }, "ofs-result"],
    ["two lines", titled("Fix\nlogin"), "one line"],
    ["too long", titled("x".repeat(71)), "at most 70 characters"],
    ["cut", titled(TITLE, { stopReason: "max_tokens" }), "max_tokens"],
  ])("is asked once more, then dropped: %s", async (_, bad, why) => {
    const s = await setUp(() => bad);
    const id = s.create();
    const { errors } = await drain(s.runtime);
    expect(errors).toBe(0);
    expect(s.store.getTask(id)?.status).toBe("waiting_gate");
    expect(s.nameOf(id)).toBe(DERIVED);
    const [first, second] = s.titleTurns();
    expect(s.titleTurns()).toHaveLength(2);
    expect(second?.sessionKey).toBe(first?.sessionKey);
    expect(second?.prompt).toContain(why);
    expect(s.store.eventsOf(id, ["title.failed"])).toMatchObject([
      { payload: { attempts: 2, reason: expect.stringContaining(why) } },
    ]);
    await drain(s.open());
    expect(s.titleTurns()).toHaveLength(2);
  });

  it("may answer well the second time", async () => {
    const s = await setUp((_, attempt) => titled(attempt === 1 ? "" : TITLE));
    const id = s.create();
    await drain(s.runtime);
    expect(s.nameOf(id)).toBe(TITLE);
  });

  it("leaves the derived title and the task's run when its turn throws", async () => {
    const s = await setUp(() => {
      throw new HarnessError("timeout", "claude-code", "it took too long");
    });
    const id = s.create();
    expect((await drain(s.runtime)).errors).toBe(0);
    expect(s.nameOf(id)).toBe(DERIVED);
    expect(s.store.getTask(id)?.status).toBe("waiting_gate");
    expect(s.store.eventsOf(id, ["title.failed"])).toMatchObject([
      { payload: { attempts: 1, reason: "it took too long" } },
    ]);
    const log = await cli(["log", id], { home: s.home });
    expect(log.out).toContain(
      "no title written, the name stays: it took too long",
    );
  });

  it("is not made while its agent is at a usage limit, and is not asked for then", async () => {
    const limit = new AgentLimit("weekly limit", Date.now() + 3_600_000);
    const s = await setUp(() => {
      throw new HarnessError("usage-limit", "claude-code", "no", { limit });
    });
    const failures = (id: string) =>
      s.store
        .eventsOf(id, ["title.failed"])
        .map(({ payload }) => [payload.attempts, payload.reason]);
    const said = expect.stringMatching(
      /^claude-code has reached its weekly limit until /,
    );
    const refused = s.create();
    s.runtime.writeTitle(s.entry, refused);
    await s.runtime.titlesWritten();
    expect(failures(refused)).toEqual([[1, said]]);
    const later = s.create();
    s.runtime.writeTitle(s.entry, later);
    await s.runtime.titlesWritten();
    expect(failures(later)).toEqual([[0, said]]);
    expect(s.titleTurns()).toHaveLength(1);
    expect(s.nameOf(later)).toBe(DERIVED);
  });

  it("is replaced by the workers' own model when the account does not have it", async () => {
    const s = await setUp((turn) => {
      if (turn.worker.harness.model !== "test-model")
        throw new HarnessError("config", "claude-code", "no such model");
      return titled(TITLE);
    });
    const id = s.create();
    await drain(s.runtime);
    expect(s.nameOf(id)).toBe(TITLE);
    expect(s.titleTurns()[1]?.prompt).toContain(REQUEST);
  });
});

describe("the record of a title a model wrote", () => {
  it("says so, names the model, and counts its cost in the task's", async () => {
    const s = await setUp(() =>
      titled(TITLE, { usage: { inputTokens: 900, costUsd: 0.25 } }),
    );
    const id = s.create();
    await drain(s.runtime);
    const [renamed] = s.store.eventsOf(id, ["task.renamed"]);
    expect(renamed?.payload).toMatchObject({
      name: TITLE,
      by: "runtime",
      actor: { kind: "runtime" },
      writtenBy: { adapter: "claude-code", model: "claude-haiku-5-5" },
    });
    const log = await cli(["log", id], { home: s.home });
    expect(log.out).toContain(
      `task titled "${TITLE}" by a model (claude-code/claude-haiku-5-5)`,
    );
    expect(log.out).toContain("$0.2500");
    const show = await cli(["show", id], { home: s.home });
    expect(show.out).toContain("$0.2500");
  });
});

describe("the task's own times and turns", () => {
  it("are the same whether or not a title was written beside them", async () => {
    const s = await setUp(() => titled(TITLE));
    const id = s.create();
    await drain(s.runtime);
    const events = s.store.events(id);
    const own = events.filter((event) => !isTitleEvent(event));
    expect(events.length - own.length).toBe(2);
    const turns = s.store.turns(id);
    const work = turns.filter(({ kind }) => kind !== "title");
    expect(taskTimes(events, turns)).toEqual(taskTimes(own, work));
    const { effective: factory } = await s.runtime.prepare(s.entry);
    const [task] = s.store.listTasks();
    if (task === undefined) throw new Error("the task is gone");
    const target = { kind: "task" } as const;
    const evidence = buildEvidence({ factory, store: s.store, task, target });
    expect(evidence).toContain("wrote change.txt");
    expect(evidence).not.toContain(TITLE);
  });
});

describe("a title that was stopped halfway", () => {
  it("keeps the turn that returned, decides nothing, and is asked for at the task's next run", async () => {
    let asked = 0;
    const s = await setUp(async (turn) => {
      asked += 1;
      if (asked === 1) return { raw: "no title" };
      if (asked > 2) return titled(TITLE);
      await new Promise((_, reject) => {
        turn.signal?.addEventListener("abort", () =>
          reject(new HarnessError("cancelled", "claude-code", "stopped")),
        );
      });
      return {};
    });
    const id = s.create();
    s.runtime.writeTitle(s.entry, id);
    await vi.waitFor(() => expect(asked).toBe(2), 10_000);
    await s.runtime.close();
    const next = s.open();
    const store = next.store(s.entry);
    const left = ["turn.completed", "title.failed", "task.renamed"] as const;
    expect(store.eventsOf(id, [...left])).toMatchObject([
      { type: "turn.completed", payload: { kind: "title", attempt: 1 } },
    ]);
    await drain(next);
    expect(nameIn(next, s.entry, id)).toBe(TITLE);
  });

  it("is asked for by one process at a time, and a dead one's claim counts for nothing", async () => {
    const s = await setUp(() => titled(TITLE));
    const folder = join(s.store.paths.dir, "title");
    mkdirSync(folder);
    const [held, left] = [s.create(), s.create()];
    // This process stands for another one that lives.
    writeFileSync(join(folder, `${held}.pid`), String(process.pid));
    writeFileSync(join(folder, `${left}.pid`), String(DEAD_PID));
    await drain(s.runtime);
    expect(s.nameOf(held)).toBe(DERIVED);
    expect(s.nameOf(left)).toBe(TITLE);
    expect(readdirSync(folder)).toEqual([`${held}.pid`]);
  });

  it.each(["claimed", "written"] as const)(
    "is not asked for when another process has it %s just before the claim",
    async (how) => {
      const s = await setUp(() => titled(TITLE));
      const id = s.create();
      // The other process has the store's transaction right before this one gets it.
      const { store } = s;
      const own = store.transaction.bind(store);
      vi.spyOn(store, "transaction").mockImplementationOnce((fn) => {
        if (how === "written")
          renameTask(s.runtime, id, TITLE, { actor: PERSON });
        else
          writeFileSync(
            join(store.paths.dir, "title", `${id}.pid`),
            String(process.pid),
          );
        return own(fn);
      });
      s.runtime.writeTitle(s.entry, id);
      await s.runtime.titlesWritten();
      expect(s.titleTurns()).toEqual([]);
      expect(s.nameOf(id)).toBe(how === "written" ? TITLE : DERIVED);
    },
  );
});
