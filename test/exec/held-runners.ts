/**
 * Runners whose agent answers when the test says so, for tests about the order in which two of
 * them act on one task. Each runner is an executor on its own connection to the factory's store,
 * as two processes would be. Nothing here waits for time: the store's clock moves when the test
 * moves it, and the test waits for the next thing a runner does (`next`), never for a moment.
 */
import type { EffectiveFactory, TurnRequest } from "../../src/model/types.js";
import { SimulatedCrash } from "../../src/exec/errors.js";
import { Executor, type RunOutcome } from "../../src/exec/executor.js";
import { FakeAgent, type FakeReply } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";

/**
 * How long a lease is held, on the test's clock. The executor renews a lease and looks for a
 * cancel on a timer of the machine's clock. With this lease and no shorter poll that timer first
 * fires after twenty real minutes, so it never takes part in a schedule.
 */
const LEASE_MS = 60 * 60_000;

/** The clock of every store of a test. It stands still until the test moves it. */
export class TestClock {
  private ms = Date.UTC(2026, 0, 1);
  readonly now = (): number => this.ms;

  /** Moves past the end of every lease taken or renewed until now. */
  expireLeases(): void {
    this.ms += LEASE_MS + 1;
  }
}

/** A turn the agent was asked for and has not answered: the runner stalls in it. */
export class HeldTurn {
  readonly request: TurnRequest;
  /** What the agent gives the runner, once the test decides it. */
  readonly answer: Promise<FakeReply>;
  private settle: ((answer: FakeReply | Promise<never>) => void) | undefined;

  constructor(request: TurnRequest) {
    this.request = request;
    this.answer = new Promise((resolve) => {
      this.settle = resolve;
    });
  }

  /** Whether the agent still owes its answer. */
  get pending(): boolean {
    return this.settle !== undefined;
  }

  /** Lets the agent return this reply to its runner. */
  release(reply: FakeReply): void {
    this.end(reply);
  }

  /** The runner's process dies in this turn: no answer can be released any more. */
  die(): void {
    this.end(Promise.reject(new SimulatedCrash("killed in a held turn")));
  }

  private end(answer: FakeReply | Promise<never>): void {
    if (!this.settle) throw new Error("this turn has already ended");
    this.settle(answer);
    this.settle = undefined;
  }
}

/** What a runner did last: asked its agent for a turn, or ended its run in one of two ways. */
export type RunnerEvent =
  | { kind: "turn"; turn: HeldTurn }
  | { kind: "ended"; outcome: RunOutcome }
  | { kind: "threw"; error: unknown };

/** One runner: an executor, its own store connection, and an agent that holds every turn. */
export class HeldRunner {
  readonly store: Store;
  readonly executor: Executor;
  private readonly happened: RunnerEvent[] = [];
  private waiting: ((event: RunnerEvent) => void) | undefined;

  constructor(factory: EffectiveFactory, clock: TestClock) {
    this.store = Store.open(factory, { now: clock.now });
    this.executor = new Executor({
      factory,
      store: this.store,
      leaseTtlMs: LEASE_MS,
      cancelPollMs: LEASE_MS,
      driver: new FakeAgent((request) => {
        const turn = new HeldTurn(request);
        this.report({ kind: "turn", turn });
        return turn.answer;
      }),
    });
  }

  /** Runs the task and gives the first thing that happens. */
  start(taskId: string): Promise<RunnerEvent> {
    this.executor.run(taskId).then(
      (outcome) => this.report({ kind: "ended", outcome }),
      (error: unknown) => this.report({ kind: "threw", error }),
    );
    return this.next();
  }

  /**
   * The next thing this runner does. A runner that goes on when it had to stop shows up as a
   * `turn` here, so a test fails on what it did and does not hang waiting for it to end.
   */
  next(): Promise<RunnerEvent> {
    const event = this.happened.shift();
    if (event) return Promise.resolve(event);
    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }

  /** The process dies in the turn: it writes nothing more and its connection is gone. */
  async kill(turn: HeldTurn): Promise<void> {
    turn.die();
    await this.next();
    this.store.close();
  }

  private report(event: RunnerEvent): void {
    const waiting = this.waiting;
    this.waiting = undefined;
    if (waiting) waiting(event);
    else this.happened.push(event);
  }
}

/** The turn of an event that must be one. */
export function heldTurn(event: RunnerEvent): HeldTurn {
  if (event.kind === "turn") return event.turn;
  throw new Error(
    event.kind === "threw"
      ? `the run threw instead of asking for a turn: ${String(event.error)}`
      : `the run ended ${event.outcome.status} instead of asking for a turn`,
  );
}
