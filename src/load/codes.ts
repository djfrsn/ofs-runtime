/**
 * Registry of every diagnostic code the load and resolve layers emit.
 *
 * `docs/validation.md` is checked against this table by a test, and every code here
 * has at least one invalid fixture case. Add a row here before emitting a new code.
 */
import type { Diagnostic, Severity } from "../model/types.js";
import { AUTONOMY_CODES } from "./codes-autonomy.js";
import { CHECKPOINT_CODES } from "./codes-checkpoints.js";
import { COMPONENT_CODES } from "./codes-components.js";
import { DELIVER_CODES } from "./codes-deliver.js";
import { FACTORY_CODES } from "./codes-factory.js";
import { FILE_CODES } from "./codes-files.js";
import { LIMIT_CODES } from "./codes-limit.js";
import { STATE_CODES } from "./codes-states.js";
import { POST_REVIEW_CODES } from "./codes-post-review.js";
import { READ_ONLY_CODES } from "./codes-read-only.js";
import { REVIEW_RULES_CODES } from "./codes-review-rules.js";
import { ROLE_CODES } from "./codes-roles.js";
import { WATCH_CODES } from "./codes-watch.js";

export const CODES = {
  ...FILE_CODES,
  ...COMPONENT_CODES,
  ...DELIVER_CODES,
  ...FACTORY_CODES,
  ...LIMIT_CODES,
  ...CHECKPOINT_CODES,
  ...STATE_CODES,
  ...POST_REVIEW_CODES,
  ...READ_ONLY_CODES,
  ...REVIEW_RULES_CODES,
  ...AUTONOMY_CODES,
  ...ROLE_CODES,
  ...WATCH_CODES,
} as const;

export type Code = keyof typeof CODES;

export interface Location {
  file?: string;
  pointer?: string;
}

/** Builds a diagnostic with the registry's default severity. */
export function diag(
  code: Code,
  message: string,
  location: Location = {},
  severity?: Severity,
): Diagnostic {
  const d: Diagnostic = {
    code,
    severity: severity ?? CODES[code].severity,
    message,
  };
  if (location.file !== undefined) d.file = location.file;
  if (location.pointer !== undefined) d.pointer = location.pointer;
  return d;
}

export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}
