import { UnknownTaskError } from '../exec/errors.js';
import { GateAnswerError } from '../exec/gates.js';
import { InterventionError } from '../exec/interventions.js';
import { MachineConfigError } from '../registry/config.js';
import { RegistryError } from '../registry/registry.js';
import { WorkspaceError } from '../registry/worktrees.js';
import { HumanOnlyError } from '../runtime/human.js';
import { LookupError } from '../runtime/records.js';
import { FactoryNotRunnableError } from '../runtime/runtime.js';
import { RuntimeBusyError } from '../runtime/start.js';
import type { CliIO } from './context.js';
import { formatDiagnostic } from './format.js';

/** Exit codes of every command. */
export const EXIT = {
  /** Done: a task completed, or waits at a gate as designed. */
  ok: 0,
  /** A task failed or was cancelled, a run stopped with an error, or a check (doctor) failed. */
  failed: 1,
  /** Usage or configuration error: bad arguments, unknown ids, an invalid or unrunnable factory, a bad config. */
  usage: 2,
} as const;

const USAGE_ERRORS = [
  MachineConfigError,
  RegistryError,
  LookupError,
  FactoryNotRunnableError,
  GateAnswerError,
  InterventionError,
  UnknownTaskError,
  HumanOnlyError,
  RuntimeBusyError,
  WorkspaceError,
];

/** Prints an error the way every command does and returns its exit code. */
export function reportError(io: CliIO, error: unknown): number {
  const message = error instanceof Error ? error.message : String(error);
  io.stderr(`error: ${message}\n`);
  const diagnostics = error instanceof RegistryError || error instanceof FactoryNotRunnableError ? error.diagnostics : [];
  for (const d of diagnostics) io.stderr(`  ${formatDiagnostic(d)}\n`);
  return USAGE_ERRORS.some((type) => error instanceof type) ? EXIT.usage : EXIT.failed;
}
