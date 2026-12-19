/**
 * A task on top of another task, and the stack its pull request is in (docs/delivery.md). Kept
 * apart from `types.ts` and from `src/exec/events.ts` so each file stays small; every event type
 * here is documented in `docs/events.md`.
 *
 * Nothing here holds anything but a pull request's own URL, which is public: a stack is built
 * from the URLs of pull requests the runtime opened itself and logged.
 */

/** Which task a task sits on top of (`ofs run --onto`, `start_task`'s `onto`). */
export interface TaskOnto {
  /** The parent's task id. A caller names a task, never a branch (decision 307). */
  task: string;
  /** The parent's branch, read from the parent's own `workspace.prepared`, never from a caller. */
  branch: string;
}

/** Why the stack of a delivery could not be made. The pull request stays open either way. */
type StackCause =
  /** The `gh stack` extension (`github/gh-stack`) is not installed. */
  | "stack-extension-missing"
  /** `gh stack link` failed: not signed in, stacks turned off, an error of the service. */
  | "stack-failed";

/** The stage visit and attempt a stack event belongs to. */
interface StackAt {
  visit: number;
  attempt: number;
}

/** `gh stack link` made the stack, or added this pull request to the one that exists. */
export interface DeliverStackLinkedPayload extends StackAt {
  /** The task this one is on top of. */
  onto: string;
  /** The pull requests that were linked, bottom to top; the last one is this task's. */
  urls: string[];
  /**
   * `created`: this task's pull request is the second of the chain, so the command made the
   * stack. `added`: the chain below it already holds more than one open pull request, which an
   * earlier delivery linked, so the command added this one to that stack (decision 311).
   */
  result: "created" | "added";
  /** The stack's own URL or number, when the command printed one. */
  stack?: string;
}

/** The task is on top of another one, and its pull request was opened without a stack. */
export interface DeliverStackSkippedPayload extends StackAt {
  onto: string;
  /** The target branch the pull request was opened against instead of the parent's branch. */
  base: string;
  /** Why: the parent was never delivered, or its pull request is merged or closed. */
  reason: string;
}

/** The stack could not be made; the attempt fails and the pull request stays open. */
export interface DeliverStackFailedPayload extends StackAt {
  cause: StackCause;
  /** One sentence for a person: what failed and what to do. Never a credential. */
  reason: string;
  /** The pull requests the command was given, bottom to top. */
  urls: string[];
}

/** The payloads of the stack events (part of `PayloadMap`). */
export interface StackPayloadMap {
  "deliver.stack_linked": DeliverStackLinkedPayload;
  "deliver.stack_skipped": DeliverStackSkippedPayload;
  "deliver.stack_failed": DeliverStackFailedPayload;
}

/**
 * The stack of a task's pull request, read from its log (the last `deliver.stack_linked`, when
 * no later `deliver.stack_skipped` or `deliver.stack_failed` took its place). What `ofs show`,
 * the MCP task record and the control room's API carry.
 */
export interface TaskStack {
  /** The pull requests of the stack, bottom to top; the last one is this task's. */
  urls: string[];
  result: "created" | "added";
  /** The stack's own URL or number, when `gh stack link` printed one. */
  stack?: string;
  /** ISO time of that event. */
  at: string;
}
