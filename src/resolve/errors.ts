import type { Code } from '../load/codes.js';

/**
 * A shared-component resolution error. The resolver turns it into a diagnostic at the
 * authored reference (or customisation) that caused it.
 */
export class ResolveError extends Error {
  constructor(
    readonly code: Code,
    message: string,
    /** JSON pointer tokens below the reference's location, when the error is about a nested key. */
    readonly at: (string | number)[] = [],
  ) {
    super(message);
  }
}
