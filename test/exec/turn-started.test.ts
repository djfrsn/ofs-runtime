/**
 * `turn.started`: the one event the runtime writes before its step ends, so a long turn is visible
 * while it runs. It must change nothing: replay, resume after a crash and the counters read the
 * same with it, without it, and on a log written before it existed.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, type FakeScript } from "../../src/exec/fake-agent.js";
import { renderLogText, renderTrace } from "../../src/exec/log.js";
import { rebuildTaskState, type TaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import type { Json } from "../../src/model/types.js";
import { taskFacts } from "../../src/numbers/index.js";
import { drive, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

const ANSWERS = [{ gate: "go_live", choice: "ship" }];
const REQUEST = "Add a --quiet flag to the build command.";

const startedOf = (events: OfsEvent[]) =>
  events.filter((e) => e.type === "turn.started");
/** The same log as it would have been written before this change. */
const withoutStarted = (events: OfsEvent[]) =>
  events.filter((e) => e.type !== "turn.started");

/** A rebuilt state with the ids that differ between two runs replaced. */
function idsAside(state: unknown, taskId: string): Json {
  return z.json().parse(
    JSON.parse(
      JSON.stringify(state)
        .split(taskId)
        .join("T")
        .replace(/g-[a-z0-9]{4,16}/g, "G"),
    ),
  );
}

/**
 * The sample script, reading the log through a second, read-only connection before it answers
 * an implement turn: what it sees there is what a person watching the control room sees while
 * the turn runs. Each read goes to `seen`.
 */
function watchingImplement(store: Store, seen: OfsEvent[][]): FakeScript {
  const script = sampleScript();
  return (turn) => {
    if (turn.kind === "stage" && turn.meta.stage === "implement") {
      const reader = Store.openReadOnly(store.paths);
      seen.push(reader.events(turn.taskId));
      reader.close();
    }
    return script(turn);
  };
}

/** The sample script, except that the first implement turn crashes after writing its files. */
function crashingOnceInImplement(): FakeScript {
  const script = sampleScript();
  let crash = true;
  return async (turn) => {
    if (crash && turn.kind === "stage" && turn.meta.stage === "implement") {
      crash = false;
      return { ...(await script(turn)), crash: true };
    }
    return script(turn);
  };
}

/** A finished run of the sample: its task and the state its log rebuilds to. */
interface FinishedRun {
  taskId: string;
  state: TaskState;
}

/** Runs the sample to the end with no crash. */
async function runWithoutCrash(): Promise<FinishedRun> {
  const factory = sampleFactory(ctx.home, "clean");
  const store = Store.open(factory);
  const executor = new Executor({
    factory,
    store,
    driver: new FakeAgent(sampleScript(), { sessions: store.sessions }),
  });
  const task = executor.createTask(REQUEST);
  await drive(executor, task.id, ANSWERS);
  const state = rebuildTaskState(store.events(task.id));
  store.close();
  return { taskId: task.id, state };
}

describe("turn.started", () => {
  it("is in the log while the turn is still running, with the worker, adapter and model", async () => {
    const factory = sampleFactory(ctx.home, "in-flight");
    const store = Store.open(factory);
    const seen: OfsEvent[][] = [];
    const agent = new FakeAgent(watchingImplement(store, seen), {
      sessions: store.sessions,
    });
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask(REQUEST);
    const { outcome } = await drive(executor, task.id, ANSWERS);
    expect(outcome.status).toBe("completed");

    const mid = seen[0] ?? [];
    const last = mid.at(-1);
    expect(last?.type).toBe("turn.started");
    if (last?.type !== "turn.started")
      throw new Error("the last event mid-turn is turn.started");
    expect(last.payload).toEqual({
      kind: "stage",
      sessionKey: `${task.id}:builder`,
      attempt: 1,
      visit: 1,
      place: "local",
    });
    expect({
      stage: last.stage,
      worker: last.worker,
      adapter: last.adapter,
      model: last.model,
    }).toEqual({
      stage: "implement",
      worker: "builder",
      adapter: "fake",
      model: "fake-model-1",
    });
    // Nothing of the step itself is in the log yet: its events come in one transaction at the end.
    expect(
      mid.some((e) => e.type === "turn.completed" && e.stage === "implement"),
    ).toBe(false);
    // `ofs log` shows it; a deterministic trace leaves it out with the rest of the bookkeeping.
    const events = store.events(task.id);
    expect(renderLogText(events)).toContain(
      "turn stage implement started by builder, attempt 1 (fake/fake-model-1)",
    );
    expect(renderTrace(events)).not.toContain("started by builder");
    // Every turn announced itself, and every announcement was answered.
    expect(startedOf(events)).toHaveLength(
      events.filter((e) => e.type === "turn.completed").length,
    );
    store.close();
  });

  it("replays to the same state with it, without it, and on a log written before it existed", async () => {
    const factory = sampleFactory(ctx.home, "replay");
    const store = Store.open(factory);
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(sampleScript(), { sessions: store.sessions }),
    });
    const task = executor.createTask(REQUEST);
    await drive(executor, task.id, ANSWERS);

    const events = store.events(task.id);
    const old = withoutStarted(events);
    expect(startedOf(events).length).toBeGreaterThan(3);
    expect(old).toHaveLength(events.length - startedOf(events).length);
    expect(rebuildTaskState(events)).toEqual(store.taskState(task.id));
    // An old log loads and replays unchanged: the same state, and it still renders.
    expect(rebuildTaskState(old)).toEqual(rebuildTaskState(events));
    expect(renderLogText(old).split("\n").length).toBe(
      renderLogText(events).split("\n").length - startedOf(events).length,
    );
    // No number changes: the status, the visits and the reported cost are the same either way.
    const withEvent = taskFacts(task.id, events);
    expect(withEvent).toEqual(taskFacts(task.id, old));
    // The run used three conversations (foreman, builder, critic) one after another, and every
    // announcement was answered: no turn is left in flight at the end.
    expect(
      new Set(startedOf(events).map((e) => e.payload.sessionKey)).size,
    ).toBeGreaterThan(1);
    expect(withEvent.openTurn).toBeUndefined();
    store.close();
  });

  it("a crash between it and the end of the step resumes to the state of a run without a crash", async () => {
    const clean = await runWithoutCrash();

    // The implement turn dies after it has been announced and has written its files.
    const factory = sampleFactory(ctx.home, "crashed");
    let offset = 0;
    const open = () => Store.open(factory, { now: () => Date.now() + offset });
    let store = open();
    const script = crashingOnceInImplement();
    const make = () =>
      new Executor({
        factory,
        store,
        driver: new FakeAgent(script, { sessions: store.sessions }),
      });
    const task = make().createTask(REQUEST);
    const { outcome } = await drive(make(), task.id, ANSWERS, () => {
      store.close(); // the dead process's connection is gone
      offset += 10 * 60_000; // later than the dead runner's lease
      store = open();
      return make();
    });
    expect(outcome.status).toBe("completed");

    const events = store.events(task.id);
    const key = `${task.id}:builder`;
    const announced = startedOf(events).filter(
      (e) =>
        e.stage === "implement" &&
        e.payload.kind === "stage" &&
        e.payload.sessionKey === key,
    );
    // The turn that died and the turn asked again: two announcements, one answer.
    expect(announced).toHaveLength(2);
    expect(
      events.filter(
        (e) =>
          e.type === "turn.completed" &&
          e.stage === "implement" &&
          e.payload.kind === "stage",
      ),
    ).toHaveLength(1);
    // The same final state as the run that never crashed, and the caches agree with the log.
    const state = rebuildTaskState(events);
    expect(state).toEqual(store.taskState(task.id));
    expect(idsAside(state, task.id)).toEqual(
      idsAside(clean.state, clean.taskId),
    );
    // Nothing counted the turn that died, and no turn is left in flight.
    const facts = taskFacts(task.id, events);
    expect(facts.openTurn).toBeUndefined();
    expect(facts.cost).toEqual(
      taskFacts(clean.taskId, withoutStarted(events)).cost,
    );
    store.close();
  });
});
