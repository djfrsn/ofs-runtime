/** Helpers shared by the runtime commands: opening the runtime, printing events, gates and outcomes. */
import { answererText } from "../exec/answerer.js";
import type { OfsEvent } from "../exec/events.js";
import type { TaskHold } from "../exec/hold-types.js";
import { renderLogText } from "../exec/log.js";
import {
  continueTask,
  type GateSummary,
  type RunSummary,
} from "../runtime/api.js";
import { assertHuman, HumanOnlyError } from "../runtime/human.js";
import { openRuntime, type Runtime } from "../runtime/runtime.js";
import type { TaskWorktree } from "../registry/worktrees.js";
import {
  invocationRuntimeOptions,
  type CliContext,
  type CliIO,
} from "./context.js";
import { EXIT, reportError } from "./exit.js";

/**
 * Opens the runtime, runs `fn`, closes the runtime (agents and stores) and sets the exit code
 * that `fn` returns, or the one of the error it throws.
 */
export async function withRuntime(
  context: CliContext,
  fn: (runtime: Runtime) => Promise<number> | number,
  options: { handleSignals?: boolean } = {},
): Promise<void> {
  let runtime: Runtime | undefined;
  const onSignal = () => {
    void runtime?.close().finally(() => process.exit(130));
  };
  try {
    runtime = openRuntime(invocationRuntimeOptions(context.options));
    if (options.handleSignals !== false) process.once("SIGINT", onSignal);
    context.setExitCode(await fn(runtime));
  } catch (error) {
    context.setExitCode(reportError(context.io, error));
  } finally {
    process.off("SIGINT", onSignal);
    await runtime?.close();
  }
}

/** Set to `1` to let `answer`, `cancel` and `retry` run without an interactive terminal (a person's own scripts). */
export const HUMAN_NON_INTERACTIVE = "OFS_HUMAN_NON_INTERACTIVE";

/** Whether the person runs the command at an interactive terminal (recorded in the event log). */
interface HumanTerminal {
  interactive: boolean;
}

/**
 * The human-only commands (`answer`, `cancel`, `retry`) refuse inside an agent (see `assertHuman`)
 * and when standard input is not an interactive terminal, unless `OFS_HUMAN_NON_INTERACTIVE=1`.
 * Returns whether the terminal is interactive, for the event log.
 */
export function humanTerminal(
  context: CliContext,
  runtime: Runtime,
  action: string,
): HumanTerminal {
  assertHuman(runtime, action);
  const interactive =
    context.options.interactive ?? process.stdin.isTTY === true;
  const env = context.options.env ?? process.env;
  if (!interactive && env[HUMAN_NON_INTERACTIVE] !== "1") {
    throw new HumanOnlyError(
      action,
      `standard input is not an interactive terminal (in a script of your own, set ${HUMAN_NON_INTERACTIVE}=1)`,
    );
  }
  return { interactive };
}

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

function age(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

function excerpt(text: string, max = 600): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/**
 * The note that stands on a gate, on one line: who is looking at it, what they said they are
 * doing and how long ago, marked stale past the machine's limit (`ofs gate note`, docs/cli.md).
 * It says nothing about who may answer: a noted gate is answered exactly like any other.
 */
function noteLine(note: NonNullable<GateSummary["note"]>): string {
  return `  note: ${answererText(note.by, note.delegate)}, ${age(note.ageSeconds)} ago${note.stale ? " (stale)" : ""}: ${note.text}`;
}

/** A gate as the human needs it: where it is, what is asked, what to answer and how. */
export function formatGate(
  gate: GateSummary,
  options: { presented?: boolean } = {},
): string {
  const out = [
    `gate ${gate.id}  ${gate.factory.name} / task ${gate.taskId} / stage ${gate.stage} / gate ${gate.gate}  (open ${age(gate.ageSeconds)})`,
    `  question: ${gate.question.trim()}`,
  ];
  if (gate.note !== undefined) out.push(noteLine(gate.note));
  if (options.presented !== false && gate.presented.trim() !== "") {
    out.push(
      `  presented: ${excerpt(gate.presented).split("\n").join("\n    ")}`,
    );
  }
  out.push(
    `  answers: ${gate.answers ? gate.answers.join(", ") : `free text (${gate.expectedOutputs.trim()})`}`,
  );
  out.push(`  answer with: ${gate.answerCommands.join("   or   ")}`);
  return out.join("\n") + "\n";
}

/** Where a task's result is: per repository, the branch, worktree, commits and a git command to look at it. */
export function formatRepositories(
  repositories: readonly TaskWorktree[],
  indent = "  ",
): string {
  const out: string[] = [];
  for (const r of repositories) {
    out.push(`${indent}${r.repository}: branch ${r.branch}`);
    out.push(
      `${indent}  worktree: ${r.path}${r.present ? "" : " (removed; the branch is kept)"}`,
    );
    out.push(
      `${indent}  base ${r.baseCommit.slice(0, 12)}, head ${r.headCommit?.slice(0, 12) ?? "unknown"}`,
    );
    out.push(`${indent}  ${resultCommand(r)}`);
  }
  return out.length > 0 ? out.join("\n") + "\n" : "";
}

function resultCommand(r: TaskWorktree): string {
  const where = r.checkout ?? r.path;
  return `see the result: git -C ${where} log --oneline ${r.baseCommit.slice(0, 12)}..${r.branch}`;
}

/** Prints how a run ended and returns the exit code. */
export function reportOutcome(io: CliIO, outcome: RunSummary): number {
  printHolds(io, outcome.taskId, outcome.holds);
  switch (outcome.status) {
    case "completed":
      io.stdout(`task ${outcome.taskId} completed\n`);
      io.stdout(formatRepositories(outcome.repositories));
      return EXIT.ok;
    case "waiting_gate":
      io.stdout(`task ${outcome.taskId} waits at a gate\n`);
      for (const gate of outcome.openGates) io.stdout(formatGate(gate));
      return EXIT.ok;
    case "failed":
      io.stdout(
        `task ${outcome.taskId} failed: ${outcome.failureReason ?? "unknown reason"}\n  retry with: ofs retry ${outcome.taskId}\n`,
      );
      return EXIT.failed;
    case "cancelled":
      io.stdout(`task ${outcome.taskId} was cancelled\n`);
      return EXIT.failed;
    case "waiting_retry":
      io.stdout(
        `task ${outcome.taskId} waits to run its command again${outcome.retryDueAt === undefined ? "" : `, due at ${outcome.retryDueAt}`}\n  continue it here with: ofs resume ${outcome.taskId}\n`,
      );
      return EXIT.ok;
    default:
      io.stdout(`task ${outcome.taskId} is ${outcome.status}\n`);
      return EXIT.ok;
  }
}

/** What keeps a task where it is until a person acts, one line each. */
function printHolds(
  io: CliIO,
  taskId: string,
  holds: readonly TaskHold[] | undefined,
): void {
  for (const hold of holds ?? [])
    io.stdout(`task ${taskId} is held: ${hold.message}\n`);
}

export function json(io: CliIO, value: unknown): void {
  io.stdout(JSON.stringify(value, null, 2) + "\n");
}

/** Continues a task in this process, printing its new events, and returns the exit code. */
export async function continueHere(
  runtime: Runtime,
  io: CliIO,
  taskId: string,
  asJson: boolean,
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
      ? { onRetryWait: waiting }
      : {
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
