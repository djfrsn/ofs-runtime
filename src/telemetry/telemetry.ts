/**
 * What the code of the runtime calls to have an operation recorded (docs/telemetry.md):
 *
 *     const rows = await telemetry.span("git.fetch", {}, async (span) => { ... });
 *
 * The task and the operation it runs inside are carried along with the asynchronous work, so no
 * caller passes them. Outside a recording (`Recorder.record`) the work is run and nothing is noted.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Facts, Feature, Operation, Size, SpanEnd } from "./names.js";

export interface SpanOptions {
  /** What it is done for, when that is not what the operation is usually done for. */
  feature?: Feature;
  facts?: Facts | undefined;
  /** The stop of the work: what throws once it is aborted was cancelled and did not fail. */
  signal?: AbortSignal;
}

/** What the work of a span may say of it. */
interface SpanNotes {
  /** How much it read or walked. */
  size(size: Size): void;
}

/** A span that has begun. */
export interface OpenSpan extends SpanNotes {
  /** The first call counts. */
  end(how?: SpanEnd): void;
}

/** What `Recording.begin` gives; `id` is what runs inside it has as its parent. */
export interface Begun {
  id: string | undefined;
  span: OpenSpan;
}

/** What records: `Recorder`. No call of it throws. */
interface Recording {
  /** Begins a span and gives its id; `parent` when it is not kept. */
  begin(name: Operation, at: SpanPlace, facts: Facts | undefined): Begun;
  /** Notes a wait that is over. */
  waited(name: Operation, at: SpanPlace, since: number): void;
  count(name: Operation, ms: number): void;
}

/** Whose work it is, and inside which operation. */
export interface SpanPlace {
  task?: string | undefined;
  factory?: string | undefined;
  parent?: string | undefined;
  feature?: Feature | undefined;
}

interface Scope extends Omit<SpanPlace, "feature"> {
  recording: Recording;
  signal: AbortSignal | undefined;
  /** What `begin` began inside the operation: it ends with it at the latest. */
  begun: OpenSpan[];
}

const scopes = new AsyncLocalStorage<Scope>();

const NOT_RECORDED: OpenSpan = { size: () => undefined, end: () => undefined };

/** Calls `ended` when the work is over, with whether it threw. */
function whenOver<T>(run: () => T, ended: (threw: boolean) => void): T {
  let result: T;
  try {
    result = run();
  } catch (error) {
    ended(true);
    throw error;
  }
  if (result instanceof Promise)
    // Beside the caller's own handlers, which get the result and the error as they are.
    result.then(
      () => ended(false),
      () => ended(true),
    );
  else ended(false);
  return result;
}

function begin(scope: Scope, name: Operation, options: SpanOptions) {
  const { task, factory, parent } = scope;
  const at = { task, factory, parent, feature: options.feature };
  return scope.recording.begin(name, at, options.facts);
}

/** Runs `run` with what it does recorded as work of `place`. */
export function recordedAs<T>(
  recording: Recording,
  place: SpanPlace,
  run: () => T,
): T {
  const { task, factory } = place;
  return scopes.run(
    { recording, task, factory, signal: undefined, begun: [] },
    run,
  );
}

export const telemetry = {
  /** Records `run` as one operation. What it returns or throws goes through unchanged. */
  span<T>(
    name: Operation,
    options: SpanOptions,
    run: (span: SpanNotes) => T,
  ): T {
    const scope = scopes.getStore();
    if (scope === undefined) return run(NOT_RECORDED);
    const { id, span } = begin(scope, name, options);
    const signal = options.signal ?? scope.signal;
    const begun: OpenSpan[] = [];
    const inside: Scope = { ...scope, parent: id, signal, begun };
    return scopes.run(inside, () =>
      whenOver(
        () => run(span),
        (threw) => {
          const stopped = signal?.aborted === true ? "cancelled" : "failed";
          const how = threw ? stopped : "ok";
          for (const one of begun) one.end(how);
          span.end(how);
        },
      ),
    );
  },

  /**
   * Begins an operation that is no function of its own; its `end` is called when it is over. It ends
   * with the operation it is inside of, so an error in between leaves nothing open. What runs
   * meanwhile is not inside it.
   */
  begin(name: Operation, options: SpanOptions = {}): OpenSpan {
    const scope = scopes.getStore();
    if (scope === undefined) return NOT_RECORDED;
    const { span } = begin(scope, name, options);
    scope.begun.push(span);
    return span;
  },

  /** Records a wait that began at `since` (milliseconds since the epoch) and ends now. */
  waited(name: Operation, since: number): void {
    const scope = scopes.getStore();
    scope?.recording.waited(name, scope, since);
  },

  /** For what happens very often: only how many there were and how long they took is kept. */
  count(name: Operation, ms: number): void {
    scopes.getStore()?.recording.count(name, ms);
  },
};
