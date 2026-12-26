/**
 * The agent driver behind the limits its agents have reached (docs/execution.md, "An agent at its
 * usage limit"). A turn whose agent is at one is not asked: it throws `AgentLimitError`, and the
 * task waits. When the time has come the turn of one task goes through, and what the agent makes
 * of it decides for all: taken, the wait is over; refused, everybody waits on.
 */
import { AgentLimit, agentLimitOf } from "../model/agent-limit.js";
import type {
  AgentDriver,
  EffectiveWorker,
  TurnRequest,
  TurnResult,
} from "../model/types.js";
import type { ToolCallsListener } from "../model/tool-call.js";
import type { LimitWait } from "./agent-limits.js";
import { isSimulatedCrash } from "./errors.js";
import { askedForByPerson, localTime } from "./limit-wait.js";
import type { Store } from "./store.js";
import { isSmallTurn } from "./title-log.js";

/** The turn a limit is in the way of. */
type LimitedTurn = Pick<
  TurnRequest,
  "kind" | "sessionKey" | "taskId" | "worker"
>;

/** The turn's agent is at its limit: refused by the agent, or not asked because others were. */
export class AgentLimitError extends Error {
  readonly turn: LimitedTurn;
  readonly wait: LimitWait;
  /** What the agent said, when it was this turn that it refused. */
  readonly refusal: Error | undefined;
  /** For `agentLimitOf`, as on the driver's own error. */
  readonly limit: AgentLimit;

  constructor(turn: LimitedTurn, wait: LimitWait, refusal?: Error) {
    const { type } = turn.worker.harness;
    const until =
      wait.resetsAt === undefined ? "" : ` until ${localTime(wait.resetsAt)}`;
    super(`${type} has reached its ${wait.what}${until}`, { cause: refusal });
    this.name = "AgentLimitError";
    this.turn = turn;
    this.wait = wait;
    this.refusal = refusal;
    this.limit = new AgentLimit(wait.what, wait.resetsAt);
  }
}

/** How a turn got to its agent: nothing stood in its way, or it finds out whether a limit is over. */
type Admitted = "free" | "try";

/**
 * Whether a report of a running turn shows that the model took it. One without a call or the words of
 * a thought does not: it may only say that the turn began, or that words came, which may be the refusal.
 */
const answers: (...report: Parameters<ToolCallsListener>) => boolean = (
  calls,
  newest,
) =>
  calls.length > 0 ||
  newest?.().thoughts.some(({ text }) => text !== "") === true;

export class LimitedDriver implements AgentDriver {
  private readonly inner: AgentDriver;
  private readonly store: Store;

  constructor(inner: AgentDriver, store: Store) {
    this.inner = inner;
    this.store = store;
  }

  limitKey(worker: EffectiveWorker): string {
    return this.inner.limitKey?.(worker) ?? worker.harness.type;
  }

  /** The limit that keeps the task from asking the worker's agent now; changes nothing. */
  inTheWay(worker: EffectiveWorker, taskId: string): LimitWait | undefined {
    const { agentLimits } = this.store;
    const agent = this.limitKey(worker);
    return agentLimits.look(agent, taskId) === "wait"
      ? agentLimits.standing(agent)
      : undefined;
  }

  /**
   * Whether the turn may be asked now; throws `AgentLimitError` when its task has to wait. A turn
   * of the small model is not worth the try: none is asked for while a limit stands.
   */
  admit(turn: LimitedTurn): Admitted {
    const { agentLimits } = this.store;
    const agent = this.limitKey(turn.worker);
    const wait = agentLimits.standing(agent);
    if (wait === undefined) return "free";
    if (!isSmallTurn(turn.kind)) {
      if (askedForByPerson(this.store, turn.taskId, wait.since)) return "try";
      const may = agentLimits.take(agent, turn.taskId);
      if (may !== "wait") return may;
    }
    throw new AgentLimitError(turn, wait);
  }

  async runTurn(request: TurnRequest): Promise<TurnResult> {
    const { agentLimits } = this.store;
    const agent = this.limitKey(request.worker);
    let finding = this.admit(request) === "try";
    const taken = () => {
      if (finding) agentLimits.over(agent);
      finding = false;
    };
    const { onToolCalls } = request;
    try {
      const result = await this.inner.runTurn({
        ...request,
        // A tool call or a thought is an answer of the model: the others need not wait for the turn's end.
        onToolCalls: (calls, newest) => {
          if (finding && answers(calls, newest)) taken();
          onToolCalls?.(calls, newest);
        },
      });
      taken();
      return result;
    } catch (error) {
      const limit = agentLimitOf(error);
      if (limit !== undefined && error instanceof Error) {
        const wait = agentLimits.reached(agent, limit, request.taskId);
        throw new AgentLimitError(request, wait, error);
      }
      if (finding && !isSimulatedCrash(error))
        agentLimits.release(agent, request.taskId);
      throw error;
    }
  }

  async closeTask(taskId: string): Promise<void> {
    await this.inner.closeTask?.(taskId);
  }

  close(): Promise<void> {
    return this.inner.close();
  }
}
