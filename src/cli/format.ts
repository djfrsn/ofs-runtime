import type { Diagnostic } from '../model/types.js';
import { countBySeverity } from '../load/diagnostics.js';

/** `<file>:<pointer> <severity> <code> <message>`; `.` stands for the factory root. */
export function formatDiagnostic(d: Diagnostic): string {
  const where = `${d.file ?? '.'}${d.pointer ? `:${d.pointer}` : ''}`;
  return `${where} ${d.severity} ${d.code} ${d.message}`;
}

export function formatSummary(diagnostics: readonly Diagnostic[]): string {
  const { errors, warnings } = countBySeverity(diagnostics);
  const counts = `${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`;
  return errors === 0 ? `valid (${counts})` : `invalid (${counts})`;
}
