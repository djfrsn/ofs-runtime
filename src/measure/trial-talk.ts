import { describeError } from "../harness/errors.js";
import type {
  AgentDriver,
  ToolCallRecord,
  TurnRequest,
  TurnResult,
  TurnUsage,
} from "../model/types.js";
import type { TrialModel } from "./trial-facts.js";

/** One turn of a trial, as it was asked and answered. */
interface TalkTurn {
  kind: TurnRequest["kind"];
  stage?: string;
  worker: string;
  harness: string;
  model: string;
  sessionKey: string;
  sessionId?: string;
  startedAt: string;
  endedAt?: string;
  prompt: string;
  /** What a new session was given of the earlier turns. */
  replayContext?: string;
  reply?: string;
  /** Every call reported so far, also of a turn that was cut. */
  toolCalls: ToolCallRecord[];
  stopReason?: string;
  /** The model the adapter says it ran. */
  answeredBy?: string;
  usage?: TurnUsage;
  /** What the turn ended with instead of a reply. */
  error?: string;
}

/**
 * The agent of one trial, with its conversation written down. The store holds the turns that were
 * answered; a turn that was cut at the time limit or that broke is only here.
 */
export class TrialTalk implements AgentDriver {
  readonly turns: TalkTurn[] = [];
  /** The system prompt of each worker that took a turn. */
  readonly workers: Record<string, string> = {};
  private readonly driver: AgentDriver;

  constructor(driver: AgentDriver) {
    this.driver = driver;
  }

  async runTurn(request: TurnRequest): Promise<TurnResult> {
    const { worker, meta } = request;
    this.workers[worker.id] = worker.prompt;
    const turn: TalkTurn = {
      kind: request.kind,
      worker: worker.id,
      harness: worker.harness.type,
      model: worker.harness.model,
      sessionKey: request.sessionKey,
      startedAt: new Date().toISOString(),
      prompt: request.prompt,
      toolCalls: [],
    };
    if (meta.stage !== undefined) turn.stage = meta.stage;
    if (request.replayContext !== undefined)
      turn.replayContext = request.replayContext;
    this.turns.push(turn);
    try {
      const result = await this.driver.runTurn({
        ...request,
        onToolCalls: (calls, newest) => {
          turn.toolCalls = [...calls];
          request.onToolCalls?.(calls, newest);
        },
      });
      turn.reply = result.text;
      turn.toolCalls = result.toolCalls;
      if (result.sessionId !== undefined) turn.sessionId = result.sessionId;
      if (result.stopReason !== undefined) turn.stopReason = result.stopReason;
      if (result.model !== undefined) turn.answeredBy = result.model;
      if (result.usage !== undefined) turn.usage = result.usage;
      return result;
    } catch (error) {
      turn.error = describeError(error);
      throw error;
    } finally {
      turn.endedAt = new Date().toISOString();
    }
  }

  async closeTask(taskId: string): Promise<void> {
    await this.driver.closeTask?.(taskId);
  }

  /** The driver serves the configuration's other trials too: `runBenchmark` closes it. */
  async close(): Promise<void> {}

  toolCalls(): ToolCallRecord[] {
    return this.turns.flatMap((turn) => turn.toolCalls);
  }

  /** Each model that was asked for, with the one that answered. */
  models(): TrialModel[] {
    const models = new Map<string, TrialModel>();
    for (const { worker, harness, model, answeredBy } of this.turns) {
      const one: TrialModel = { worker, harness, asked: model };
      if (answeredBy !== undefined) one.answered = answeredBy;
      models.set(JSON.stringify(one), one);
    }
    return [...models.values()];
  }
}
