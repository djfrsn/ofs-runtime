/**
 * The answer of the landing route (`landing.ts`), which the Landing tab of the settings page of the
 * new control room reads. Each part is there when the factory's own `factory.yaml` declares it, and
 * absent when the file says nothing: no default is filled in. No field holds a path of this machine.
 */

/** The ways a change lands that `LAND_BY` names. */
export type LandsBy = "direct" | "queue" | "merge" | "person";

/** What the strategy does first about a red target branch: one of its three words, or a script's choice. */
export type RedDoes = "ask" | "revert" | "fix" | "custom";

/** Where in `factory.yaml` it is set. */
interface Declared {
  /** The line, from 1; absent when it is set through an alias, which has no line of its own. */
  line?: number;
}

export interface LandingResponse {
  now: string;
  factory: { id: string; name: string };
  /** Why the file could not be read; nothing else is said then. */
  problem?: string;
  /** The names of the repositories the file lists. */
  repositories: string[];
  /** The branch changes land on (`LAND_BASE`), when the file names one. */
  base?: string;
  /** How a change lands: `LAND_BY` of the landing stage. Without `by`, a value this route does not know. */
  lands?: Declared & { by?: LandsBy };
  /** Whether the forge's checks run beside the review and are waited for. */
  early?: Declared & { wait: boolean };
  /** What happens when the target branch is red: the script `MEND_STRATEGY` names. */
  red?: Declared & {
    /** Read from the script itself; absent when it could not be read. */
    does?: RedDoes;
    /** The script, by its path in the factory's folder, or its name alone where it was not found. */
    script: string;
    /** The automation that starts a task at that stage, and whether its file has it on. */
    watch?: { automation: string; on: boolean };
  };
  /** `x-ofs.taskTag`. Without `tag`, a value the runtime refuses. */
  tag?: Declared & { tag?: string };
  /** The tag the runtime writes when the file names none. */
  defaultTag: string;
}
