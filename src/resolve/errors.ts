import type { Code } from "../load/codes.js";

/**
 * A shared-component resolution error. The resolver turns it into a diagnostic at the
 * authored reference (or customisation) that caused it.
 */
export class ResolveError extends Error {
  readonly code: Code;
  /** JSON pointer tokens below the reference's location, when the error is about a nested key. */
  readonly at: (string | number)[];

  constructor(code: Code, message: string, at: (string | number)[] = []) {
    super(message);
    this.code = code;
    this.at = at;
  }
}
