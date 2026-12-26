/**
 * Messages into a turn that is running (docs/harness.md, "A message during a turn"). The turn
 * stays one `session/prompt`: the agent answers it once, after what it was handed, so the turn's
 * text, usage, limits and permission rules are those of the whole turn without anything added up
 * here. What is left to do is to know of each message whether it went in before the turn is over,
 * and whether the agent went on after it (`model-calls.ts`): one it took and did not read is given
 * to the worker's next turn.
 */
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import type { Steer } from "../model/steer.js";
import type { TurnRequest, TurnResult } from "../model/types.js";
import type { AcpAgentProcess } from "./acp-client.js";
import type { AdapterConfig } from "./adapters.js";
import { ModelCalls } from "./model-calls.js";

/** How long a turn that has ended waits for the answer to a message it was handed. */
const ANSWER_GRACE_MS = 10_000;

/** The session of the turn, as far as a message goes into it. */
interface SteeredSession {
  process: Pick<AcpAgentProcess, "canSteer" | "steer">;
  sessionId: string;
}

export class TurnSteering {
  private readonly session: SteeredSession;
  private readonly adapter: AdapterConfig;
  private readonly calls: ModelCalls;
  private readonly graceMs: number;
  private readonly asked = new Set<Promise<boolean>>();
  private readonly givenUp: Promise<false>;
  private giveUp: () => void = () => undefined;
  private open = false;

  constructor(
    session: SteeredSession,
    adapter: AdapterConfig,
    graceMs = ANSWER_GRACE_MS,
  ) {
    this.session = session;
    this.adapter = adapter;
    this.calls = new ModelCalls(adapter.ways?.callEnds);
    this.graceMs = graceMs;
    this.givenUp = new Promise((resolve) => {
      this.giveUp = () => resolve(false);
    });
  }

  /** Tells the turn's asker how to hand it a message, when its agent takes one. */
  offer(request: TurnRequest): void {
    const { capabilities } = this.adapter;
    if (!capabilities.steering || !this.session.process.canSteer) return;
    this.open = true;
    request.onSteerable?.(this.steer);
  }

  /** What the agent reports in the turn, each report in its order. */
  onUpdate(update: SessionUpdate): void {
    this.calls.onUpdate(update);
  }

  private readonly steer: Steer = (text) => {
    if (!this.open) return Promise.resolve(false);
    const answer = Promise.race([this.hand(text), this.givenUp]);
    this.asked.add(answer);
    return answer;
  };

  /** An agent that refuses the request itself is not asked again in this turn. */
  private async hand(text: string): Promise<boolean> {
    try {
      const words = [{ type: "text" as const, text }];
      const { process, sessionId } = this.session;
      return await process.steer(sessionId, words, () => this.calls.take());
    } catch {
      this.open = false;
      return false;
    }
  }

  /**
   * The turn is over: it takes no more, and every message it was handed has its answer when this
   * resolves. One the agent leaves without an answer counts as not taken, so it is sent again.
   */
  async end(): Promise<void> {
    this.open = false;
    const timer = setTimeout(this.giveUp, this.graceMs);
    await Promise.all(this.asked);
    clearTimeout(timer);
  }

  /** Says in the turn's result how many of the messages the agent took it did not go on to read. */
  note(result: TurnResult): void {
    const { unread } = this.calls;
    if (unread > 0) result.unreadMessages = unread;
  }
}
