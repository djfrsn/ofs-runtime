/**
 * The ACP session a turn runs in, as `AcpAgentDriver` keeps it between turns, and what the
 * agent reported for it when the runtime opened, loaded or configured it.
 */
import type { TurnReasoning } from "../model/types.js";
import type { AcpAgentProcess } from "./acp-client.js";

/** What the agent reports for a session once the runtime has configured it. */
export interface SessionSettings {
  /**
   * The model in use: the requested id when it went through the environment, else the value
   * the agent reports for its model option (its own name, e.g. `haiku`).
   */
  model?: string;
  /** The reasoning level the agent reports for the session, when it reports one. */
  reasoning?: TurnReasoning;
}

export interface LiveSession extends SessionSettings {
  processKey: string;
  process: AcpAgentProcess;
  sessionId: string;
  adapter: string;
  cwd: string;
  turns: number;
  /** Last cost the agent reported for this session, to turn cumulative figures into per-turn ones. */
  lastReportedCost?: number;
}

export interface OpenedSession {
  live: LiveSession;
  resumed: boolean;
  /** True when this turn opens a new conversation (system prompt and replay go into the prompt). */
  fresh: boolean;
}
