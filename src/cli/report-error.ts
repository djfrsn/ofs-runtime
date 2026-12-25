/**
 * Printing an error the way every command does, and the exit code it gets. It is a module of its
 * own because it imports the error types of the whole runtime: only a command that runs needs
 * them, never one that is being registered (decision 371). The codes are in `exit.ts`.
 */
import { UnknownTaskError } from "../exec/errors.js";
import { FactoryChangedError } from "../exec/factory-digest.js";
import { GateNoteError } from "../exec/gate-note-write.js";
import { GateAnswerError } from "../exec/gates.js";
import { InterventionError } from "../exec/interventions.js";
import { QaError } from "../exec/qa-ask.js";
import { ImproveError } from "../improve/record-write.js";
import { MeasureError } from "../measure/scorers.js";
import { PluginError } from "../plugins/errors.js";
import { MachineConfigError } from "../registry/config.js";
import { WorkspaceError } from "../registry/manifest.js";
import { RegistryError } from "../registry/registry.js";
import { DelegateError } from "../runtime/delegate.js";
import { HumanOnlyError } from "../runtime/human.js";
import { LookupError } from "../runtime/records.js";
import { TaskRunError } from "../runtime/run.js";
import { FactoryNotRunnableError } from "../runtime/runtime.js";
import { RuntimeBusyError } from "../runtime/start.js";
import type { CliIO } from "./context.js";
import { EXIT } from "./exit.js";
import { formatDiagnostic } from "./format.js";

const USAGE_ERRORS = [
  MachineConfigError,
  RegistryError,
  LookupError,
  FactoryNotRunnableError,
  GateAnswerError,
  GateNoteError,
  InterventionError,
  UnknownTaskError,
  HumanOnlyError,
  DelegateError,
  RuntimeBusyError,
  WorkspaceError,
  ImproveError,
  MeasureError,
  PluginError,
  QaError,
];

/** Prints an error the way every command does and returns its exit code. */
export function reportError(io: CliIO, error: unknown): number {
  const message = error instanceof Error ? error.message : String(error);
  io.stderr(`error: ${message}\n`);
  const diagnostics =
    error instanceof RegistryError || error instanceof FactoryNotRunnableError
      ? error.diagnostics
      : [];
  for (const d of diagnostics) io.stderr(`  ${formatDiagnostic(d)}\n`);
  // A changed factory is not an error to fix: its message already says what a person runs.
  if (
    error instanceof TaskRunError &&
    !(error.cause instanceof FactoryChangedError)
  ) {
    const id = error.taskId;
    io.stderr(
      `task ${id} in ${error.factory.name} stopped with this error and is ${error.status === "running" ? "left running (status running; nothing runs it now)" : error.status}; its state and workspace are kept.\n`,
    );
    if (error.aboutModel) {
      io.stderr(
        `  the model comes from the worker's \`model\` or \`harness.model\` in the factory (or from \`workerDefaults\`); check that this agent offers it.\n`,
      );
    }
    io.stderr(
      `  after fixing the cause, continue it with: ofs resume ${id}\n  or drop it with: ofs cancel ${id}\n`,
    );
  }
  // A run that stopped on a configuration problem (a repository without a checkout) is still a usage error.
  const cause = error instanceof TaskRunError ? error.cause : error;
  return USAGE_ERRORS.some((type) => cause instanceof type)
    ? EXIT.usage
    : EXIT.failed;
}
