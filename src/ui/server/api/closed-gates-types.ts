/**
 * What `GET /api/task/<id>/closed-gates` says (`closed-gates.ts`): the gates of a task that were
 * evaluated when their stage completed and did not open, so no person was asked there. Types only,
 * so the control room's page can name them without the server's code.
 */

/**
 * A gate that stayed closed, from its `gate.evaluated` event with `open: false`. `openIf` is a
 * command of the factory (`x-ofs.openIf`) that exited with something else than 0; `model` is the
 * worker of the scope, asked the gate's `when`.
 */
export interface ClosedGateView {
  /** The gate's name in the blueprint. */
  gate: string;
  /** The stage whose completion it stands after; absent where the event names none. */
  stage?: string;
  how: "openIf" | "model";
  /** `openIf`: the command as the factory has it, and how it ended (`null`: it did not exit). */
  command?: string;
  exitCode?: number | null;
  /** `model`: the worker's reason, as it wrote it. */
  reason?: string;
  /** When it was decided. */
  at: string;
}

export interface ClosedGatesResponse {
  /** Oldest first. A gate that is evaluated again on a later visit of its stage is here again. */
  gates: ClosedGateView[];
}
