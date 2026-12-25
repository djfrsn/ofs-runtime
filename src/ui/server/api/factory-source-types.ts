/**
 * The answer of the source route (`factory-source.ts`), which the Machine tab of the settings page
 * reads. No field holds a path of this machine.
 */

/** Limits on an agent's turn, in seconds, as they apply: `maxSeconds` is absent when there is none. */
export interface TurnLimitsView {
  stallSeconds: number;
  maxSeconds?: number;
}

export interface FactorySourceResponse {
  now: string;
  factory: { id: string; name: string };
  /** What the machine's config says the factory is read from: the checkout, or a branch. */
  source: "checkout" | "branch";
  /** The branch it is read from, or the one checked out; absent on a detached checkout. */
  branch?: string;
  /** The branch's commit as last fetched, or the one checked out. */
  commit?: string;
  /** Of a checkout in git: whether the factory's folder has changes that are not committed. */
  uncommitted?: boolean;
  /** Why the factory could not be read there; no limits are said then. */
  problem?: string;
  /** The limits on a turn, from `factory.yaml` as it is written. */
  turn?: TurnLimitsView & {
    /** Whether `x-ofs.defaults.turn` sets the stall limit; else it is the runtime's own. */
    stallSet: boolean;
    /** The stages that set their own, by name; each value they leave out is the factory's. */
    stages: (TurnLimitsView & { stage: string })[];
  };
}
