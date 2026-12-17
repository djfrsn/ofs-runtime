/** Helpers shared by the runtime commands: opening the runtime, printing events, gates and outcomes. */
import type { OfsEvent } from '../exec/events.js';
import { renderLogText } from '../exec/log.js';
import { continueTask, type GateSummary, type RunSummary } from '../runtime/api.js';
import { openRuntime, type Runtime } from '../runtime/runtime.js';
import type { CliContext, CliIO } from './context.js';
import { EXIT, reportError } from './exit.js';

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
    runtime = openRuntime({ ...context.options.runtime, ...(context.options.env ? { env: context.options.env } : {}), ...(context.options.cwd ? { cwd: context.options.cwd } : {}) });
    if (options.handleSignals !== false) process.once('SIGINT', onSignal);
    context.setExitCode(await fn(runtime));
  } catch (error) {
    context.setExitCode(reportError(context.io, error));
  } finally {
    process.off('SIGINT', onSignal);
    await runtime?.close();
  }
}

/**
 * Prints a task's events as they arrive, one line each (the text log without times). Rendering
 * the whole log keeps the scope indentation right; only lines not printed yet are written.
 */
export class EventPrinter {
  private readonly events: OfsEvent[] = [];
  private printed = 0;

  constructor(
    private readonly io: CliIO,
    private readonly indent = '  ',
  ) {}

  /** Events already in the log before this command: kept for indentation, not printed. */
  seed(events: readonly OfsEvent[]): void {
    this.events.push(...events);
    this.printed = lines(this.events).length;
  }

  push = (event: OfsEvent): void => {
    this.events.push(event);
    const all = lines(this.events);
    for (const line of all.slice(this.printed)) this.io.stdout(`${this.indent}${line}\n`);
    this.printed = all.length;
  };
}

function lines(events: readonly OfsEvent[]): string[] {
  return renderLogText(events, { deterministic: true }).split('\n').filter((l) => l !== '');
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

/** A gate as the human needs it: where it is, what is asked, what to answer and how. */
export function formatGate(gate: GateSummary, options: { presented?: boolean } = {}): string {
  const out = [
    `gate ${gate.id}  ${gate.factory.name} / task ${gate.taskId} / stage ${gate.stage} / gate ${gate.gate}  (open ${age(gate.ageSeconds)})`,
    `  question: ${gate.question.trim()}`,
  ];
  if (options.presented !== false && gate.presented.trim() !== '') {
    out.push(`  presented: ${excerpt(gate.presented).split('\n').join('\n    ')}`);
  }
  out.push(`  answers: ${gate.answers ? gate.answers.join(', ') : `free text (${gate.expectedOutputs.trim()})`}`);
  out.push(`  answer with: ${gate.answerCommands.join('   or   ')}`);
  return out.join('\n') + '\n';
}

/** Prints how a run ended and returns the exit code. */
export function reportOutcome(io: CliIO, outcome: RunSummary): number {
  switch (outcome.status) {
    case 'completed':
      io.stdout(`task ${outcome.taskId} completed\n`);
      return EXIT.ok;
    case 'waiting_gate':
      io.stdout(`task ${outcome.taskId} waits at a gate\n`);
      for (const gate of outcome.openGates) io.stdout(formatGate(gate));
      return EXIT.ok;
    case 'failed':
      io.stdout(`task ${outcome.taskId} failed: ${outcome.failureReason ?? 'unknown reason'}\n  retry with: ofs retry ${outcome.taskId}\n`);
      return EXIT.failed;
    case 'cancelled':
      io.stdout(`task ${outcome.taskId} was cancelled\n`);
      return EXIT.failed;
    default:
      io.stdout(`task ${outcome.taskId} is ${outcome.status}\n`);
      return EXIT.ok;
  }
}

export function json(io: CliIO, value: unknown): void {
  io.stdout(JSON.stringify(value, null, 2) + '\n');
}

/** Continues a task in this process, printing its new events, and returns the exit code. */
export async function continueHere(runtime: Runtime, io: CliIO, taskId: string, asJson: boolean): Promise<number> {
  const printer = new EventPrinter(io);
  const say = (message: string) => io.stdout(`${message}\n`);
  const outcome = await continueTask(runtime, taskId, asJson ? {} : { onEvent: printer.push, onWait: say, onFollow: say });
  if (asJson) {
    json(io, outcome);
    return outcome.status === 'failed' || outcome.status === 'cancelled' ? EXIT.failed : EXIT.ok;
  }
  return reportOutcome(io, outcome);
}
