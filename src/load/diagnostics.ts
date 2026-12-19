import type { Diagnostic } from "../model/types.js";

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Deterministic order: file, pointer, severity (errors first), code, message. */
export function sortDiagnostics(
  diagnostics: readonly Diagnostic[],
): Diagnostic[] {
  return [...diagnostics].sort(
    (a, b) =>
      compare(a.file ?? "", b.file ?? "") ||
      compare(a.pointer ?? "", b.pointer ?? "") ||
      compare(
        a.severity === "error" ? "0" : "1",
        b.severity === "error" ? "0" : "1",
      ) ||
      compare(a.code, b.code) ||
      compare(a.message, b.message),
  );
}

export function countBySeverity(diagnostics: readonly Diagnostic[]): {
  errors: number;
  warnings: number;
} {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  return { errors, warnings: diagnostics.length - errors };
}
