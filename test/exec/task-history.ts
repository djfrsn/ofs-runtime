/**
 * `play` makes a task's history (`task-history-data.ts`) happen to the tasks of a small factory,
 * through the runtime's own functions, and holds the runtime to its rules on the way: after every
 * saved step each task's rows are what replaying its log gives (the comparison of `ofs verify`),
 * and at the end the task is at an end or at a wait a person can see. The generated test and the
 * plain ones beside it (`task-history.test.ts`) play the same data.
 *
 * Agents and checks are scripted, the clock is the history's own, and the runner is killed by an
 * error thrown between two saved steps, after which its connection writes nothing.
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SimulatedCrash } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, type FakeReply } from "../../src/exec/fake-agent.js";
import {
  answerGate,
  GateAnswerError,
  type GateAnswerInput,
} from "../../src/exec/gates.js";
import {
  cancelTask,
  InterventionError,
  retryTask,
} from "../../src/exec/interventions.js";
import { Store, TERMINAL_STATUSES } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { renameTask } from "../../src/runtime/rename.js";
import type { StoreSource } from "../../src/runtime/records.js";
import {
  type Act,
  actWords,
  type CommandDoes,
  type During,
  endFault,
  EXIT_FILE,
  factoryOf,
  gateAnswers,
  type History,
  named,
  type Outcomes,
  savedWork,
  type Step,
  type TurnDoes,
  type Work,
} from "./task-history-data.js";

/** Longer than any test: the timer that renews a lease never takes part in a history. */
const LEASE_MS = 60 * 60_000;
const EXIT = { succeeds: 0, waits: 75, fails: 1 } satisfies Record<
  CommandDoes,
  number
>;
const REPLIES = {
  done: reply.done(),
  nonsense: reply.raw("I forgot the result."),
  asks: reply.needsGate("ask", "Which one?"),
} satisfies Record<Exclude<TurnDoes, "breaks">, FakeReply>;
/** More runs than any history needs to come to rest. */
const RUNS_TO_REST = 60;
/** More saves and results than any one run has: a runner that goes round in circles is stopped. */
const MOST_REACHED = 300;
const PERSON = { by: "someone", channel: "cli" };

/** The agent's process fails in a turn: the run ends with this error and the task stays running. */
class AgentBroke extends Error {}

/** One runner's process: its own connection, and whether it was killed. */
interface Runner {
  store: Store;
  executor: Executor;
  killed: boolean;
}

const words = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

class World {
  private readonly tasks: string[] = [];
  /** The first rule that did not hold. Nothing goes on after it. */
  private broken: Error | undefined;
  private now = Date.UTC(2026, 0, 1);
  /** The last event looked at. */
  private seq = 0;
  private readonly history: History;
  private readonly home: string;
  private readonly factory: EffectiveFactory;
  /** The connection of the people's commands. */
  private readonly people: Store;
  private runner: Runner | undefined;
  /** The task the runner works on, what happens meanwhile, and how many saves and results it had. */
  private task = 0;
  private during: readonly During[] = [];
  private reached = 0;

  constructor(history: History, home: string, prepare: Prepare) {
    this.history = history;
    this.home = home;
    this.factory = factoryOf(history.parts, home);
    this.people = this.open(() => {});
    prepare(this.people.paths.stateDb);
  }

  start(): void {
    const { executor } = this.living();
    while (this.tasks.length < this.history.tasks)
      this.tasks.push(executor.createTask("Write a note.").id);
  }

  close(): void {
    this.runner?.store.close();
    this.people.close();
  }

  /** Throws the first rule that did not hold. */
  check(): void {
    if (this.broken !== undefined) throw this.broken;
  }

  events(task: number): OfsEvent[] {
    return this.people.events(this.id(task));
  }

  async step(step: Step): Promise<void> {
    if (step.do === "run") await this.run(step.task, step.during);
    else if (step.do === "wait") this.comeDue(step.task);
    else this.act(step.task, step);
    this.check();
  }

  /** Runs the task undisturbed until it is at an end or at a wait for a person, and looks at that. */
  async rest(task: number): Promise<void> {
    const taskId = this.id(task);
    for (let runs = 0; runs < RUNS_TO_REST; runs += 1) {
      const done = await this.run(task, []);
      this.check();
      if (this.people.getTask(taskId)?.status === "waiting_retry")
        this.comeDue(task);
      else if (done) break;
    }
    const events = this.events(task);
    const { status, retryDueAt } = this.people.getTask(taskId) ?? {};
    const ended = TERMINAL_STATUSES.some((end) => end === status);
    const open = this.people.listGates({ taskId, status: "open" }).length;
    const lease = this.people.leaseOwner(taskId);
    const fault = gateAnswers(events).fault ?? endFault(events, status);
    if (fault !== undefined) this.fail(`task ${task + 1}: ${fault}`);
    else if (!ended && !(status === "waiting_gate" && open === 1))
      this.fail(
        `task ${task + 1} is ${status} with ${open} open gates and no runner goes on with it: it is at no end and at no wait a person can see`,
      );
    else if (ended && retryDueAt !== undefined)
      this.fail(`task ${task + 1} is ${status} and its command is still due`);
    else if (lease !== undefined && lease.expiresAt > this.now)
      this.fail(`task ${task + 1} rests and a runner still holds it`);
    this.check();
  }

  private id(task: number): string {
    return this.tasks[task % this.tasks.length]!;
  }

  /** Notes a broken rule, ends the runner and gives the error. */
  private fail(message: string): Error {
    this.broken ??= new Error(message);
    if (this.runner !== undefined) this.runner.killed = true;
    return this.broken;
  }

  // -------------------------------------------------------------------------
  // After every saved step
  // -------------------------------------------------------------------------

  /** A connection that has each transaction looked at that wrote to the log. */
  private open(saved: () => void, killed = () => false): Store {
    const store = Store.open(this.factory, {
      now: () => this.now,
      env: { OFS_HOME: this.home },
    });
    const transaction = store.transaction.bind(store);
    let depth = 0;
    store.transaction = <T>(fn: () => T): T => {
      if (killed()) throw new SimulatedCrash("this runner is dead");
      depth += 1;
      let result: T;
      try {
        result = transaction(fn);
      } finally {
        depth -= 1;
      }
      if (depth === 0 && this.look(store)) saved();
      return result;
    };
    return store;
  }

  /** Holds every task's rows against its log. False when nothing was added to the log. */
  private look(store: Store): boolean {
    const before = this.seq;
    this.seq = store.maxSeq();
    if (this.seq === before) return false;
    for (const [at, { id }] of store.listTasks().entries()) {
      const { differences } = verifyTaskState(store, id);
      if (differences.length === 0) continue;
      const added = [...store.rawEvents({ afterSeq: before })];
      throw this.fail(
        [
          `the stored state of task ${at + 1} is not what its log gives, after the step that saved ${added.map(({ type }) => type).join(", ")}:`,
          ...differences.map(({ message }) => `- ${message}`),
        ].join("\n"),
      );
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // The runner
  // -------------------------------------------------------------------------

  /** The runner, or the next one when it was killed: that one waits until the dead one's lease is over. */
  private living(): Runner {
    if (this.runner?.killed === false) return this.runner;
    if (this.runner !== undefined) {
      this.runner.store.close();
      this.now += LEASE_MS + 1;
    }
    const store = this.open(
      () => {
        // Nothing runs while the tasks are made.
        if (this.tasks.length < this.history.tasks) return;
        this.beforeCommand();
        this.goneOn();
      },
      () => runner.killed,
    );
    const agent = new FakeAgent(() => this.turn(), {
      sessions: store.sessions,
    });
    const executor = new Executor({
      factory: this.factory,
      store,
      leaseTtlMs: LEASE_MS,
      cancelPollMs: LEASE_MS,
      driver: {
        runTurn: async (request) => {
          const { stage, visit, attempt: nth, gate: afterGate } = request.meta;
          this.begin({ what: "turn", stage, visit, nth, afterGate });
          const result = await agent.runTurn(request);
          this.goneOn();
          return result;
        },
        close: () => agent.close(),
      },
      runCommand: async () => {
        const { phase } = store.getPosition(this.id(this.task));
        if (phase.kind !== "checks") throw new Error("a check in no check");
        const { stage, visit, attempt: nth } = phase;
        this.begin({ what: "check", stage, visit, nth });
        const passes = this.next("checks", ["check.ran"]) !== "fails";
        this.goneOn();
        return { exitCode: passes ? 0 : 1, timedOut: false, output: "" };
      },
    });
    const runner: Runner = { store, executor, killed: false };
    this.runner = runner;
    return runner;
  }

  /** Runs the task once. False when the runner was killed or its agent broke. */
  private async run(task: number, during: readonly During[]): Promise<boolean> {
    const runner = this.living();
    Object.assign(this, { task, during, reached: 0 });
    try {
      await runner.executor.run(this.id(task));
      return !runner.killed;
    } catch (error) {
      if (!runner.killed && !(error instanceof AgentBroke))
        this.fail(`the runner stopped with an error: ${words(error)}`);
      return false;
    }
  }

  /** The runner saved a step or got a result: what is to happen now, happens. */
  private goneOn(): void {
    this.reached += 1;
    if (this.reached > MOST_REACHED)
      throw this.fail(
        `task ${this.task + 1}: one run saved or got a result ${MOST_REACHED} times and goes on: it comes to no rest`,
      );
    for (const { at, act } of this.during) {
      if (at !== this.reached) continue;
      if (act.do === "kill") {
        this.living().killed = true;
        throw new SimulatedCrash("the runner is killed");
      }
      this.act(this.task, act);
    }
  }

  /** Work begins: it is none whose result is saved. */
  private begin(work: Work): void {
    if (savedWork(this.events(this.task)).has(named(work)))
      throw this.fail(
        `task ${this.task + 1}: a step whose result was saved is run again: ${named(work)}`,
      );
  }

  /**
   * The next outcome of a kind: the one after as many as the log holds, so that work asked for
   * again after a crash comes to the same.
   */
  private next<K extends keyof Outcomes>(
    kind: K,
    ends: readonly OfsEvent["type"][],
  ): Outcomes[K][number] | undefined {
    const had = this.events(this.task).filter(({ type }) =>
      ends.includes(type),
    );
    return this.history.outcomes[kind][had.length];
  }

  private turn(): FakeReply {
    const does = this.next("turns", ["turn.completed", "error"]) ?? "done";
    if (does === "breaks") throw new AgentBroke("the agent broke");
    return REPLIES[does];
  }

  /** A command that has just been started finds how it is to end in a file. */
  private beforeCommand(): void {
    const last = this.events(this.task).at(-1);
    if (last?.type !== "command.started") return;
    const { stage, payload } = last;
    const { visit, run: nth } = payload;
    this.begin({ what: "command", stage, visit });
    this.begin({ what: "command", stage, visit, nth });
    const does = this.next("commands", ["command.ended"]) ?? "succeeds";
    writeFileSync(join(this.home, EXIT_FILE), `${EXIT[does]}\n`);
  }

  // -------------------------------------------------------------------------
  // The people
  // -------------------------------------------------------------------------

  private comeDue(task: number): void {
    const due = this.people.getTask(this.id(task))?.retryDueAt;
    if (due !== undefined) this.now = Math.max(this.now, due);
  }

  /** Does what a person does. A refusal is an outcome like any other; any other error is a fault. */
  private act(task: number, act: Act): void {
    const id = this.id(task);
    try {
      if (act.do === "cancel") cancelTask(this.people, id, PERSON);
      else if (act.do === "retry") retryTask(this.people, id, PERSON);
      else if (act.do === "answer") this.answer(id, act);
      else
        renameTask(this.source(), id, act.name, {
          actor: { kind: "person", name: PERSON.by, via: "cli" },
        });
    } catch (error) {
      if (error instanceof InterventionError) return;
      throw this.fail(`${actWords(act)}: ${words(error)}`);
    }
  }

  /** Answers a gate, and holds the runtime to taking just the answers it must take. */
  private answer(
    taskId: string,
    { says, back }: Extract<Act, { do: "answer" }>,
  ): void {
    const gate = this.people.listGates({ taskId }).at(-1 - back);
    if (gate === undefined) return;
    const { open } = gateAnswers(this.people.events(taskId));
    const { status } = this.people.getTask(taskId) ?? {};
    const fits =
      gate.id === open &&
      !TERMINAL_STATUSES.some((end) => end === status) &&
      (gate.answers?.includes(says) ?? says !== "");
    const input: GateAnswerInput = { channel: "cli" };
    if (says !== "") input.choice = says;
    let taken = true;
    try {
      answerGate(this.people, gate.id, input, "someone");
    } catch (error) {
      if (!(error instanceof GateAnswerError)) throw error;
      taken = false;
    }
    if (taken !== fits)
      throw new Error(
        `gate ${gate.gate} of ${gate.stage} ${taken ? "took an answer it must refuse" : "refused an answer it must take"} (${gate.id === open ? "it waits for an answer" : "that opening is over"}, the task was ${status})`,
      );
  }

  /** The factory as `ofs rename` finds it. */
  private source(): StoreSource {
    const { name, root } = this.factory;
    return {
      factories: () => [{ id: this.people.factoryId, name, path: root }],
      store: () => this.people,
      config: () => {
        throw new Error("a rename reads no machine config");
      },
    };
  }
}

let empty: string | undefined;

/** A new home with the factory's empty state store, which is made once and copied. */
function newHome(): string {
  const home = mkdtempSync(join(tmpdir(), "ofs-history-"));
  if (empty === undefined) {
    empty = mkdtempSync(join(tmpdir(), "ofs-history-empty-"));
    const parts = { check: false, command: false, gate: false };
    Store.open(factoryOf(parts, empty), { env: { OFS_HOME: empty } }).close();
  }
  cpSync(empty, home, { recursive: true });
  return home;
}

/** Gets the state store before the first task is in it: a test that needs a fault puts one there. */
export type Prepare = (stateDb: string) => void;

/**
 * Plays the history in a folder of its own and gives each task's log. Throws at the first rule
 * that does not hold.
 */
export async function play(
  history: History,
  prepare: Prepare = () => {},
): Promise<OfsEvent[][]> {
  const home = newHome();
  const world = new World(history, home, prepare);
  try {
    world.start();
    for (const step of history.steps) await world.step(step);
    const tasks = history.tasks === 1 ? [0] : [0, 1];
    for (const task of tasks) await world.rest(task);
    return tasks.map((task) => world.events(task));
  } finally {
    world.close();
    rmSync(home, { recursive: true, force: true });
  }
}
