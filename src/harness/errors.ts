import type { TurnCut } from "../model/types.js";

/** Error codes the harness layer reports to the executor. */
import { z } from "zod";

export type HarnessErrorCode =
  /** The adapter process could not be started. */
  | "spawn-failed"
  /** The adapter process exited or closed its connection while the runtime needed it. */
  | "agent-exited"
  /** The agent is not signed in. The user must sign in to that agent; the runtime never does. */
  | "auth-required"
  /** The adapter lacks something the factory or the adapter config declares. */
  | "capability-mismatch"
  /** A setup request ran longer than its timeout, or a turn was cut by one of its limits (`cut`). */
  | "timeout"
  /** The caller aborted the turn. */
  | "cancelled"
  /** The worker's model or reasoning level could not be selected. */
  | "config"
  /** The agent answered with an error or something the runtime cannot use. */
  | "protocol";

export class HarnessError extends Error {
  readonly code: HarnessErrorCode;
  /** Adapter name (`harness.type`) the error is about. */
  readonly adapter: string;
  /** Set on a turn the driver cut: which limit cut it and what the agent last sent (`turnCutOf`). */
  readonly cut: TurnCut | undefined;

  constructor(
    code: HarnessErrorCode,
    adapter: string,
    message: string,
    options?: { cause?: unknown; cut?: TurnCut },
  ) {
    super(message, options);
    this.name = "HarnessError";
    this.code = code;
    this.adapter = adapter;
    this.cut = options?.cut;
  }
}

/** A thrown object that is not an `Error` but carries a string `message`. */
const messageSchema = z.object({ message: z.string() });

/** A short, value-free description of an unknown thrown value. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  const withMessage = messageSchema.safeParse(error);
  if (withMessage.success) return withMessage.data.message;
  return String(error);
}
