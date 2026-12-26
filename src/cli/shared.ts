/**
 * Helpers shared by the runtime commands: opening the runtime, printing gates and outcomes.
 *
 * What it imports is what every command that opens the runtime pays for, so three things that
 * only some commands need live next to it: printing a task's events and continuing it
 * (`continue.ts`, which reaches the executor), the human-only check (`human-terminal.ts`, which
 * reaches `runtime/human.ts`), and printing an error (`report-error.ts`, loaded in the `catch`
 * below only when there is an error to print). Decision 364.
 */
import { actorSuffix } from "../exec/actor.js";
import { answererText } from "../exec/answerer.js";
import type { TaskHold } from "../exec/hold-types.js";
import type { GateSummary, RunSummary } from "../runtime/api.js";
import { openRuntime, type Runtime } from "../runtime/runtime.js";
import type { TaskWorktree } from "../registry/task-worktrees.js";
import {
  invocationRuntimeOptions,
  type CliContext,
  type CliIO,
} from "./context.js";
import { EXIT } from "./exit.js";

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
    runtime = openRuntime({
      onNotice: (line) => context.io.stderr(`${line}\n`),
      ...invocationRuntimeOptions(context.options),
    });
    if (options.handleSignals !== false) process.once("SIGINT", onSignal);
    context.setExitCode(await fn(runtime));
  } catch (error) {
    const { reportError } = await import("./report-error.js");
    context.setExitCode(reportError(context.io, error));
  } finally {
    process.off("SIGINT", onSignal);
    await runtime?.close();
  }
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
  return `  note: ${answererText(note.by, note.delegate)}, ${age(note.ageSeconds)} ago${note.stale ? " (stale)" : ""}: ${note.text}${actorSuffix(note)}`;
}

/** A gate as the human needs it: where it is, what is asked, what to answer and how. */
export function formatGate(
  gate: GateSummary,
  options: { presented?: boolean } = {},
): string {
  // The task's name and ticket key stand beside its id, so a person reading the open gates can
  // tell which piece of work each one belongs to (decisions 403 and 915).
  const task = taskName(gate.taskId, gate.ticket, gate.name);
  const out = [
    `gate ${gate.id}  ${gate.factory.name} / ${task} / stage ${gate.stage} / gate ${gate.gate}  (open ${age(gate.ageSeconds)})`,
    // A question of several lines (a proof plan, a task's open decisions) stays under its label.
    `  question: ${gate.question.trim().split("\n").join("\n    ")}`,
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

/** A task as a confirmation names it: its id, and its ticket key when it carries one. */
export interface NamedTask {
  id: string;
  ticket?: string | undefined;
}

/**
 * How a reader names a task: its id, with its ticket key beside it when it carries one, so every
 * confirmation says which slice of the plan the task is (decision 403). A caller that has the
 * task's friendly name gives it too, and it stands between the two.
 */
export function taskName(
  taskId: string,
  ticket: string | undefined,
  name?: string,
): string {
  const named =
    name === undefined ? `task ${taskId}` : `task ${taskId} "${name}"`;
  return ticket === undefined ? named : `${named} (ticket ${ticket})`;
}

/** Prints how a run ended and returns the exit code. */
export function reportOutcome(io: CliIO, outcome: RunSummary): number {
  const task = taskName(outcome.taskId, outcome.ticket, outcome.name);
  printHolds(io, task, outcome.holds);
  switch (outcome.status) {
    case "completed":
      io.stdout(`${task} completed\n`);
      io.stdout(formatRepositories(outcome.repositories));
      return EXIT.ok;
    case "waiting_gate":
      io.stdout(`${task} waits at a gate\n`);
      for (const gate of outcome.openGates) io.stdout(formatGate(gate));
      return EXIT.ok;
    case "failed":
      io.stdout(
        `${task} failed: ${outcome.failureReason ?? "unknown reason"}\n  retry with: ofs retry ${outcome.taskId}\n`,
      );
      return EXIT.failed;
    case "cancelled":
      io.stdout(`${task} was cancelled\n`);
      return EXIT.failed;
    case "waiting_retry":
      io.stdout(
        `${task} waits${outcome.waiting === undefined ? "" : `: ${outcome.waiting}`}${outcome.retryDueAt === undefined ? "" : `, due at ${outcome.retryDueAt}`}\n  continue it here with: ofs resume ${outcome.taskId}\n`,
      );
      return EXIT.ok;
    default:
      // Of a paused one it was just said who paused it and how it goes on.
      if (outcome.holds?.some(({ kind }) => kind === "paused") !== true)
        io.stdout(`${task} is ${outcome.status}\n`);
      return EXIT.ok;
  }
}

/** What keeps a task where it is until a person acts, one line each. */
function printHolds(
  io: CliIO,
  task: string,
  holds: readonly TaskHold[] | undefined,
): void {
  for (const hold of holds ?? [])
    io.stdout(`${task} is held: ${hold.message}\n`);
}

export function json(io: CliIO, value: unknown): void {
  io.stdout(JSON.stringify(value, null, 2) + "\n");
}
