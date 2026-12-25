/** What the checks of `ofs doctor` (`checks.ts`) are given and what they give back. */
import type { Store } from "../exec/store.js";
import type { ForgeFetch } from "../identity/forge.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";

export interface DoctorCheck {
  status: "ok" | "warn" | "fail";
  check: string;
  /** What `ofs doctor` prints: one line, or a line and what stands under it. */
  detail: string;
  /** Said in place of `detail` to a reader who may see no folder, where `detail` is only one. */
  withoutFolder?: string;
}

/** Where this machine's state lives and how that was chosen. */
export interface HomeFacts {
  path: string;
  from: "OFS_HOME" | "default";
}

/** One adapter's sign-in check: a session opened with no prompt, or the agent's own error. */
export interface SessionCheck {
  adapter: string;
  /** The agent opened a session here. */
  ok: boolean;
  /** Models it offers for a new session. Absent when no session opened. */
  models?: number;
  /** The agent's own error, shortened. Absent when a session opened. */
  error?: string;
  /** A registered factory's workers would use this adapter; otherwise a failure is a warning. */
  used: boolean;
}

/** A factory that can run here: its definition under this machine's roles, and its log. */
export interface UsableFactory {
  effective: EffectiveFactory;
  warnings: readonly Diagnostic[];
  /** Undefined when no task was created in it yet and the host makes no store. */
  store: Store | undefined;
}

/** Why a factory cannot run here. */
interface UnusableFactory {
  problem: string;
  /** Every one, warnings included. */
  diagnostics: readonly Diagnostic[];
  /** This host cannot tell whether it can run: a warning, not a failure. */
  unchecked?: true;
}

/** The machine the checks are of. */
export interface MachineHost {
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
  /** The runtime's home. */
  readonly home: string;
}

/** The machine with its factories, and how one is read. */
export interface DoctorHost extends MachineHost {
  /** The one request the App check of an identity makes. Default: the global fetch. */
  readonly forge?: ForgeFetch | undefined;
  factory(entry: RegisteredFactory): Promise<UsableFactory | UnusableFactory>;
  /** Called when the checks of a usable factory are done. */
  release?(entry: RegisteredFactory): Promise<void>;
  /** Applied to an agent's own error before it is shortened, so nothing is cut in half first. */
  clean?(text: string): string;
}

/** Which checks are run. */
export interface DoctorScope {
  /** Open a session with each agent; the old spelling `--no-sessions` says no. */
  sessions: boolean;
  /** Reach nothing outside this machine, and so open no session either. */
  offline: boolean;
}
