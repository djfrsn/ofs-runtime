/**
 * The ACP session a turn runs in, as `AcpAgentDriver` keeps it between turns. Types only: the
 * driver imports them with `import type`, so this module is never loaded at run time.
 */
import type { AcpAgentProcess } from "./acp-client.js";
import type { SessionSettings } from "./session-setup.js";

/**
 * `model` and `reasoning` are what the agent reported when the session was opened or loaded (a
 * loaded session reports them again), and a `config_option_update` it sends later replaces both
 * (a model the worker pins in the environment stays); a level it changes so is its own, `default`
 * (decision 405).
 */
export interface LiveSession extends SessionSettings {
  processKey: string;
  process: AcpAgentProcess;
  sessionId: string;
  adapter: string;
  cwd: string;
  /** The model and reasoning level it was configured for (`askedSettings`). */
  asked: string;
  turns: number;
  /**
   * Last cost the agent reported for this session, to turn cumulative figures into per-turn ones.
   * A loaded session starts with the one the task's log holds, when it holds one.
   */
  lastReportedCost?: number | undefined;
  /**
   * The level last put in the record for this session (`reasoning` as JSON, `null` for none), by
   * a session report or a turn's result: a kept session whose level differs from it is reported
   * again before its next turn, so a turn that then fails still leaves its level (405).
   */
  recorded?: string;
}

export interface SessionForTurn {
  live: LiveSession;
  /** How the driver got it: a session it keeps, one it loaded, or a new one. */
  action: "reuse" | "load" | "new";
  resumed: boolean;
  /** True when this turn opens a new conversation (system prompt and replay go into the prompt). */
  fresh: boolean;
}
