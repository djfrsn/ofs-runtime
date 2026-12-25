/** What `AcpAgentDriver` is made with. Types only. */
import type { SessionTable, TurnLimits } from "../model/types.js";
import type { AdapterConfig } from "./adapters.js";
import type { HarnessEventListener } from "./events.js";
import type { PermissionPolicy } from "./permissions.js";
import type { PricesConfig } from "./prices.js";
import type { PreviousCost } from "./turn-usage.js";

export interface AcpAgentDriverOptions {
  /** Adapter table (see `resolveAdapters`). */
  adapters: Record<string, AdapterConfig>;
  /** Where sessions are recorded between turns and runs. Default: in memory. */
  sessions?: SessionTable;
  /** Permission policy for every agent. Default: `defaultPermissionPolicy()`. */
  policy?: PermissionPolicy;
  /** The parent environment the agent environment is derived from. Default: `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * Limits for turns whose request carries none (the factory default; see `TurnRequest.limits`).
   * Default: the built-in stall limit and no limit on a turn's wall time.
   */
  turnLimits?: TurnLimits;
  /** Timeout for `initialize`, `session/new`, `session/load` and config requests. Default 120 s. */
  requestTimeoutMs?: number;
  /** Wait after `session/cancel` before the agent process is killed. Default 10 s. */
  cancelGraceMs?: number;
  /** Transcript events: text chunks, tool calls, permission decisions, session and config changes. */
  onEvent?: HarnessEventListener;
  /**
   * The machine config's `prices` section, over the built-in token prices: the estimate of a turn
   * whose adapter reports tokens but no cost (`prices.ts`). Omitted: the built-in prices alone.
   */
  prices?: PricesConfig | undefined;
  /** The total a session last reported, from the task's log; asked when a session is loaded. */
  previousCost?: PreviousCost;
}
