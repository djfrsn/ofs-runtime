import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import type { Actor } from "../exec/actor.js";
import type { CommandEnvRule } from "../exec/command-env.js";
import type { Store } from "../exec/store.js";
import type { TrialIsolation } from "./trial-facts.js";
import type { JudgeCandidate } from "./judge-model.js";

/**
 * What `ofs score` and `ofs bench` need from the runtime assembly (machine config, registry, the
 * real agent driver). The commands depend on this interface only; the assembly implements it.
 */

type DriverPurpose =
  /** Scorer judges and the benchmark correctness judge. */
  | { kind: "judge" }
  /** The agents of one benchmark configuration. */
  | {
      kind: "trial";
      configuration: string;
      /** A task of the suite has files its agents must not be able to read. */
      hiddenFiles: boolean;
    };

export interface MeasureFactory {
  factory: EffectiveFactory;
  /** The factory's own state store (`$OFS_HOME/factories/<id>/state.db`). */
  store: Store;
  /** A new driver (for example `AcpAgentDriver` with the machine's adapters and permission policy). The caller closes it. */
  createDriver(purpose: DriverPurpose): AgentDriver;
  /** How the agents of a suite with hidden files are kept from them. Absent: such a suite starts none. */
  trialIsolation?(): TrialIsolation;
  /** `owner/name` -> absolute path of the local checkout, from the machine config. */
  checkouts: Readonly<Record<string, string>>;
  /** Harness type that `model: <id>` selects. Default `claude-code`. */
  defaultHarnessType?: string;
  /** The models this machine has set up for its roles: one judges for a scorer that names none. */
  judges?: readonly JudgeCandidate[];
  /** The runtime's environment: it decides `$OFS_HOME`. Commands never get it whole. */
  env?: NodeJS.ProcessEnv;
  /**
   * The machine's rule for the environment of the commands a benchmark runs: the runtime's
   * environment as the parent and `commands.env.pass` (docs/config.md).
   */
  commands?: CommandEnvRule;
  /** Who runs the command, for the events it writes (docs/events.md). */
  actor?: Actor;
  /** Closes the store and anything else `openFactory` opened. */
  close(): Promise<void>;
}

export interface MeasureDeps {
  /**
   * Opens a factory: `selector` is the `--factory` value (a registered name or a directory), or
   * undefined for the factory of the current directory.
   */
  openFactory(selector: string | undefined): Promise<MeasureFactory>;
}

class NotWiredError extends Error {
  constructor() {
    super(
      "not wired: `ofs score` and `ofs bench` need the runtime assembly (machine config, registry, agent driver), which is not connected in this build",
    );
  }
}

/** The default until the runtime assembly is connected: every call throws "not wired". */
export const notWiredMeasureDeps: MeasureDeps = {
  openFactory(): Promise<MeasureFactory> {
    return Promise.reject(new NotWiredError());
  },
};
