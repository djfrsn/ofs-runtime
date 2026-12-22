/**
 * Printing a task's events as they arrive, and continuing a task in this process. A module of
 * its own because it reaches the run path of the runtime API (and with it the executor): a
 * command that only reads state must not load it (decision 371).
 */
import type { Actor } from "../exec/actor.js";
import type { OfsEvent } from "../exec/events.js";
import { renderLogText } from "../exec/log.js";
import { commandActor } from "../runtime/actor.js";
import { continueTask } from "../runtime/api.js";
import type { Runtime } from "../runtime/runtime.js";
import type { CliIO } from "./context.js";
import { EXIT } from "./exit.js";
import { json, reportOutcome } from "./shared.js";

/**
 * Prints a task's events as they arrive, one line each (the text log without times). Rendering
 * the whole log keeps the scope indentation right; only lines not printed yet are written.
 */
export class EventPrinter {
  private readonly events: OfsEvent[] = [];
  private printed = 0;
  private readonly io: CliIO;
  private readonly indent: string;

  constructor(io: CliIO, indent = "  ") {
    this.io = io;
    this.indent = indent;
  }

  /** Events already in the log before this command: kept for indentation, not printed. */
  seed(events: readonly OfsEvent[]): void {
    this.events.push(...events);
    this.printed = lines(this.events).length;
  }

  push = (event: OfsEvent): void => {
    this.events.push(event);
    const all = lines(this.events);
    for (const line of all.slice(this.printed))
      this.io.stdout(`${this.indent}${line}\n`);
    this.printed = all.length;
  };
}

function lines(events: readonly OfsEvent[]): string[] {
  return renderLogText(events, { deterministic: true })
    .split("\n")
    .filter((l) => l !== "");
}

/**
 * Continues a task in this process, printing its new events, and returns the exit code. `actor` is
 * who the run is recorded as started by; default: who runs this command.
 */
export async function continueHere(
  runtime: Runtime,
  io: CliIO,
  taskId: string,
  asJson: boolean,
  actor: Actor = commandActor(runtime),
): Promise<number> {
  const printer = new EventPrinter(io);
  const say = (message: string) => io.stdout(`${message}\n`);
  // A wait for the next run of a command stage goes to standard error, with the time, also with
  // `--json`: the JSON on standard output stays one object (docs/cli.md).
  const waiting = (message: string) => io.stderr(`${message}\n`);
  const outcome = await continueTask(
    runtime,
    taskId,
    asJson
      ? { actor, onRetryWait: waiting }
      : {
          actor,
          onEvent: printer.push,
          onWait: say,
          onFollow: say,
          onRetryWait: waiting,
        },
  );
  if (asJson) {
    json(io, outcome);
    return outcome.status === "failed" || outcome.status === "cancelled"
      ? EXIT.failed
      : EXIT.ok;
  }
  return reportOutcome(io, outcome);
}
