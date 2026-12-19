import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import type { Store } from "../exec/store.js";

/**
 * What `ofs score` and `ofs bench` need from the runtime assembly (machine config, registry, the
 * real agent driver). The commands depend on this interface only; the assembly implements it.
 */

export type DriverPurpose =
  /** Scorer judges and the benchmark correctness judge. */
  | { kind: "judge" }
  /** The agents of one benchmark configuration. */
  | { kind: "trial"; configuration: string };

export interface MeasureFactory {
  factory: EffectiveFactory;
  /** The factory's own state store (`$OFS_HOME/factories/<id>/state.db`). */
  store: Store;
  /** A new driver (for example `AcpAgentDriver` with the machine's adapters and permission policy). The caller closes it. */
  createDriver(purpose: DriverPurpose): AgentDriver;
  /** `owner/name` -> absolute path of the local checkout, from the machine config. */
  checkouts: Readonly<Record<string, string>>;
  /** Harness type that `model: <id>` selects. Default `claude-code`. */
  defaultHarnessType?: string;
  /** Extra environment for check commands (never logged). */
  env?: NodeJS.ProcessEnv;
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

export class NotWiredError extends Error {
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
