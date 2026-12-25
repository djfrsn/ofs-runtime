/**
 * Messages into a turn that is running (docs/harness.md, "A message during a turn"). The turn
 * stays one `session/prompt`: the agent answers it once, after what it was handed, so the turn's
 * text, usage, limits and permission rules are those of the whole turn without anything added up
 * here. What is left to do is to know of each message whether it went in before the turn is over.
 */
import type { Steer, TurnRequest } from "../model/types.js";
import type { AcpAgentProcess } from "./acp-client.js";
import type { AdapterConfig } from "./adapters.js";

/** How long a turn that has ended waits for the answer to a message it was handed. */
const ANSWER_GRACE_MS = 10_000;

export class TurnSteering {
  private readonly proc: Pick<AcpAgentProcess, "canSteer" | "steer">;
  private readonly sessionId: string;
  private readonly graceMs: number;
  private readonly asked = new Set<Promise<boolean>>();
  private readonly givenUp: Promise<false>;
  private giveUp: () => void = () => undefined;
  private open = false;

  constructor(
    proc: Pick<AcpAgentProcess, "canSteer" | "steer">,
    sessionId: string,
    graceMs = ANSWER_GRACE_MS,
  ) {
    this.proc = proc;
    this.sessionId = sessionId;
    this.graceMs = graceMs;
    this.givenUp = new Promise((resolve) => {
      this.giveUp = () => resolve(false);
    });
  }

  /** Tells the turn's asker how to hand it a message, when its agent takes one. */
  offer(request: TurnRequest, adapter: AdapterConfig): void {
    if (!adapter.capabilities.steering || !this.proc.canSteer) return;
    this.open = true;
    request.onSteerable?.(this.steer);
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
      return await this.proc.steer(this.sessionId, [{ type: "text", text }]);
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
}
