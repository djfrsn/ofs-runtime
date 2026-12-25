/** The answer of `GET /api/task/<id>/blocked` (`blocked.ts`). */
export interface TaskBlockedResponse {
  /** The ids of the open gates the worker asked for because it needs a decision; empty for none. */
  gates: string[];
}
