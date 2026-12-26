/** A tool call of a turn, as its record keeps it. */
import type { NewestOfTurn } from "./conversation.js";
import type { PermissionRecord } from "./permission-record.js";

/** Is told the calls of a running turn so far, and can ask for its thoughts and what those that run wrote last. */
export type ToolCallsListener = (
  calls: readonly ToolCallRecord[],
  newest?: () => NewestOfTurn,
) => void;

export interface ToolCallRecord extends PermissionRecord {
  /** ACP tool kind when known: read, edit, delete, move, search, execute, think, fetch, other. */
  kind: string;
  title: string;
  /** For `execute`: the command line, when the adapter reports it. */
  command?: string;
  status?: string;
  /** When the driver first heard of the call, ISO 8601; absent in turns stored before times were recorded (docs/harness.md). */
  startedAt?: string;
  /** When its agent said that a call it had announced as `pending` runs; absent when it never told the two apart. */
  begunAt?: string;
  /** When the call first reached a final status (`completed` or `failed`); absent when it never did. */
  endedAt?: string;
}
