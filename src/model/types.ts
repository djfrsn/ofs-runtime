/**
 * Shared contracts between the layers of the runtime.
 *
 *   load  ->  LoadedFactory       (parsed, schema-valid documents, no expansion)
 *   resolve -> EffectiveFactory   (extends expanded, inheritance applied)
 *   exec  ->  runs an EffectiveFactory's blueprint through an AgentDriver
 *
 * Layers import these types and nothing else from each other where possible. This file imports
 * types only (`test/improve/imports.test.ts`), so its few values, the turn limits below, are pure.
 */
import type { ConversationEntry, ResultSink } from "./conversation.js";

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------

export type Severity = "error" | "warning";

export interface Diagnostic {
  /** Stable machine-readable code, e.g. `yaml/duplicate-key`, `blueprint/end-unreachable`. */
  code: string;
  severity: Severity;
  message: string;
  /** Path relative to the factory root, with `/` separators. Never absolute. */
  file?: string;
  /** Location inside the document, as a JSON pointer (e.g. `/blueprint/stages/triage/to/0`). */
  pointer?: string;
}

// ---------------------------------------------------------------------------
// Loaded (raw) factory
// ---------------------------------------------------------------------------

export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export interface LoadedYamlFile {
  /** Factory-relative path with `/` separators. */
  file: string;
  /** The parsed mapping. */
  data: JsonObject;
}

export interface LoadedMarkdownFile extends LoadedYamlFile {
  /** Raw Markdown body after the closing frontmatter fence, line endings normalised to LF. */
  body: string;
}

export interface LoadedBenchmarkSuite {
  slug: string;
  suite: LoadedYamlFile;
  /** Task slug -> task file. */
  tasks: Record<string, LoadedYamlFile>;
}

/** A factory tree as read from disk. Documents are schema-valid but nothing is expanded. */
export interface LoadedFactory {
  /** Absolute path of the factory root. Never copy this into diagnostics, snapshots or factory files. */
  root: string;
  factory: LoadedYamlFile;
  /** Keyed by directory name (path-derived identity). */
  workers: Record<string, LoadedMarkdownFile>;
  automations: Record<string, LoadedMarkdownFile>;
  runners: Record<string, LoadedYamlFile>;
  webhooks: Record<string, LoadedYamlFile>;
  /** Keyed by slug (directory name). */
  scorers: Record<string, LoadedMarkdownFile>;
  /** Keyed by suite slug. */
  benchmarks: Record<string, LoadedBenchmarkSuite>;
  /** Factory-relative paths of every `SKILL.md` found under `skills/**` and `workers/<name>/skills/**`. */
  skillFiles: string[];
}

// ---------------------------------------------------------------------------
// Effective (resolved) factory
// ---------------------------------------------------------------------------

export type RepoRef = {
  owner: string;
  name: string;
  codeForge?: string;
  deferred?: boolean;
};

export type EffectiveHarness = {
  /** Adapter name, e.g. `claude-code`. `model: <id>` shorthand resolves to the runtime's default harness type. */
  type: string;
  model: string;
  reasoningLevel?: string;
  auth?: JsonObject;
};

export interface EffectiveWorker {
  /**
   * Local workers: the directory name. Shared workers staffed directly by a blueprint
   * (no local directory): the versionless shared name, e.g. `warp/core/task-worker`.
   */
  id: string;
  /** True when the worker has a `workers/<id>/worker.md` in the factory tree. */
  local: boolean;
  /** `foreman`, `custom`, or any other declared role. */
  role: string;
  description?: string;
  /** Final system prompt, with shared-component parameters applied. */
  prompt: string;
  harness: EffectiveHarness;
  runner?: string;
  secrets: string[];
  mcpServers: JsonObject;
  requiredRepos: RepoRef[];
  /** Effective hook sources: the worker's list (or the default), then the factory-level list. */
  hooks: JsonObject[];
  networkPolicy?: JsonObject | null;
  /** Resolved shared base, when the worker extends or is a shared component: `warp/core/task-worker@1.0.0`. */
  sharedBase?: string;
  /** Extension fields (`x-*`) of the worker frontmatter, by key. */
  ext: JsonObject;
}

/** One outgoing transition. An unconditional edge has no `when`. */
export interface Edge {
  /** Sibling stage name, or `end`. */
  to: string;
  when?: string;
  ext: JsonObject;
}

export interface Gate {
  name: string;
  when?: string;
  prompt: string;
  outputs: string;
  ext: JsonObject;
}

interface StageBase {
  name: string;
  displayName?: string;
  description?: string;
  /** Effective worker id (key of `EffectiveFactory.workers`). */
  worker: string;
  inputs?: string;
  outputs?: string;
  /** In declaration order. */
  gates: Gate[];
  /** In declaration order. Never empty. */
  to: Edge[];
  /** Extension fields (`x-*`) of the stage, by key. `x-ofs` holds this runtime's settings. */
  ext: JsonObject;
  /** Set on stages that came from a shared blueprint: the resolved reference, e.g. `warp/core@1.0.0`. */
  importedFrom?: string;
}

export interface LeafStage extends StageBase {
  kind: "leaf";
  /** Resolved prompt text: file contents loaded, shared-component parameters applied. */
  prompt: string;
  /** The text of the rules file `x-ofs.review.rules` names (`src/review/rules.ts`); absent without one. */
  reviewRules?: string;
}

export interface ScopeStage extends StageBase {
  kind: "scope";
  /** The nested scope. `scope.worker === worker`. */
  scope: Scope;
}

export type Stage = LeafStage | ScopeStage;

export interface Scope {
  /** `root` for the root scope, otherwise the name of the stage that holds the scope. */
  name: string;
  /** Effective worker id that drives this scope. */
  worker: string;
  /** Entry edges, in order. Targets are stages of this scope. */
  start: Edge[];
  /** In declaration order (insertion order of the record). */
  stages: Record<string, Stage>;
}

export interface ExpandedBlueprint {
  root: Scope;
  /**
   * Extension fields (`x-*`) of the `blueprint` object of factory.yaml, by key. `x-ofs.finally`
   * lives here: it belongs to the whole task, not to a stage (docs/execution.md).
   */
  ext: JsonObject;
}

type FolderText = Record<"path" | "base64" | "sha256", string>;
/** A factory's folder that its commands name, as it was read (`src/exec/factory-folder.ts`). */
export interface FactoryFolder {
  /** Every path under which a command may name the folder. */
  at: string[];
  /** By path in the folder, with `/`; `sha256` is the digest of the text `base64`. */
  files: (FolderText & { executable: boolean })[];
  /** Folders that are not kept and stay where they are (`node_modules`). */
  links: { path: string; to: string }[];
}

export interface EffectiveFactory {
  /** Absolute path of the factory root. */
  root: string;
  name: string;
  description?: string;
  repositories: RepoRef[];
  codeForges: string[];
  /** Keyed by effective worker id. */
  workers: Record<string, EffectiveWorker>;
  /** Id of the single effective foreman. */
  foreman: string;
  blueprint?: ExpandedBlueprint;
  /** Extension fields (`x-*`) of factory.yaml, by key. */
  ext: JsonObject;
  /** The factory's folder, when a command of the blueprint names it. */
  folder?: FactoryFolder;
  /** The loaded tree the factory was resolved from (scorers, benchmarks, automations, ... live here). */
  loaded: LoadedFactory;
  /** Resolved shared components, for `ofs validate --explain` and lock output: ref -> resolved version and source. */
  components: ResolvedComponent[];
}

export interface ResolvedComponent {
  kind: "blueprint" | "worker";
  /** As authored, e.g. `warp/core@^1`. */
  ref: string;
  /** Selected version, e.g. `1.0.0`. */
  version: string;
  /** Human-readable source description without machine-local paths, e.g. `git:owner/repo@ref` or `registry:<name>`. */
  source: string;
}

// ---------------------------------------------------------------------------
// Turn limits (read from `x-ofs` by the executor, enforced by the harness)
// ---------------------------------------------------------------------------

/**
 * The runtime does not limit how long an agent may work, only how long it may send **nothing**:
 * the stall limit. A hard limit on the wall time of a turn is off unless a factory or a stage
 * sets it. Factory files speak in whole seconds, the code in milliseconds. See docs/harness.md.
 */

/** How long an agent may send nothing before its turn is cut, when nothing says otherwise. */
export const DEFAULT_STALL_SECONDS = 1800;

/** The smallest limit a factory may set: under a minute, a working agent looks stalled. */
export const MIN_TURN_SECONDS = 60;

/** `x-ofs.turn` of a stage, or `x-ofs.defaults.turn` of a factory, in whole seconds. */
export interface TurnSettings {
  /** No activity from the agent for this long cuts the turn. */
  stallSeconds: number;
  /** Hard limit on the turn's wall time. Absent: none, however long the agent works. */
  maxSeconds?: number;
}

/** The same limits in milliseconds, as a driver enforces them on one turn. */
export interface TurnLimits {
  stallMs: number;
  maxMs?: number;
}

/** The built-in limits: cut a turn that goes quiet, never one that is working. */
export const DEFAULT_TURN_SETTINGS: TurnSettings = {
  stallSeconds: DEFAULT_STALL_SECONDS,
};

export function turnLimits(settings: TurnSettings): TurnLimits {
  return settings.maxSeconds === undefined
    ? { stallMs: settings.stallSeconds * 1000 }
    : {
        stallMs: settings.stallSeconds * 1000,
        maxMs: settings.maxSeconds * 1000,
      };
}

// ---------------------------------------------------------------------------
// Agent driver (the seam between the executor and the harness layer)
// ---------------------------------------------------------------------------

/** What the runtime asks an agent session to do in one turn. */
export type TurnKind =
  /** Do the work of a leaf stage and return its outputs. */
  | "stage"
  /** Scope worker: pick one of the allowed edges, or decide whether a conditional gate opens. */
  | "edge"
  | "gate"
  /** LLM judge (scorers, benchmark success criteria). */
  | "judge"
  /** A small model's: title a task, sort complaints, choose a task's branch (`runtime/small-model.ts`). */
  | "title"
  | "sort"
  | "branch";

export interface TurnRequest {
  taskId: string;
  kind: TurnKind;
  /** A turn of a review stage (`x-ofs.review`): its edits, deletes and moves are refused (docs/harness.md). */
  review?: boolean;
  /**
   * A turn of a delivering stage (`x-ofs.deliver`): it only writes the pull request's description.
   * Refused edits, deletes and moves like a review's (docs/delivery.md). Omitted for every other.
   */
  deliver?: boolean;
  /**
   * A turn of a stage declared read-only (`x-ofs.readOnly`): it only writes the stage's outputs.
   * Refused edits, deletes and moves like a review's (docs/execution.md). Omitted for every other.
   */
  readOnly?: boolean;
  /** The worker whose session runs this turn. */
  worker: EffectiveWorker;
  /**
   * Stable key of the conversation this turn belongs to. The executor decides the key
   * (by default one conversation per task and worker); the driver maps it to an adapter session.
   */
  sessionKey: string;
  /** Working directory for the agent (the task workspace). */
  cwd: string;
  /** The task's scratch folder (`src/exec/scratch.ts`); omitted for a turn that has none. */
  scratch?: string;
  /** Full prompt for this turn. */
  prompt: string;
  /**
   * Context to replay if the driver has to open a new session for a key that already had
   * turns (the adapter cannot resume). Omitted when there is nothing to replay.
   */
  replayContext?: string;
  /**
   * For logs and traces. `gate`: for a `gate` turn, the gate being decided; for a `stage` turn, the gate the stage
   * asked for and that was just answered (the turn continues the stage with the answer).
   */
  meta: {
    stage?: string;
    scope?: string;
    visit?: number;
    attempt?: number;
    gate?: string;
  };
  /** Limits of this turn (`x-ofs.turn` of the stage, else the factory's). Omitted: the driver's own (docs/harness.md). */
  limits?: TurnLimits;
  signal?: AbortSignal;
  /**
   * Called when a call of the running turn is first reported or ends, with every call so far. The
   * executor records them for `ofs show <task> --times` (394); omitted, only the turn's end is.
   */
  onToolCalls?: (calls: readonly ToolCallRecord[]) => void;
  /** The driver opened or loaded the turn's session, before the prompt; `configured` false: its settings failed (405). */
  onSession?: (opened: OpenedSession, configured: boolean) => void;
  results?: ResultSink; // where the driver puts what came back in the turn; omitted, none is kept
  /** Called once, when the prompt is with an agent that takes a message during a turn (docs/harness.md). */
  onSteerable?: (steer: Steer) => void;
}

/** Hands the running turn a message; false: the agent did not take it. Resolves before the turn does, never rejects. */
export type Steer = (text: string) => Promise<boolean>;
export interface ToolCallRecord {
  /** ACP tool kind when known: read, edit, delete, move, search, execute, think, fetch, other. */
  kind: string;
  title: string;
  /** For `execute`: the command line, when the adapter reports it. */
  command?: string;
  /** What the runtime's permission policy answered, when the agent asked. */
  permission?: "allowed" | "denied";
  /** Why, and what decided (`decidingRule` in `src/harness/permissions.ts`) unless a default did. */
  permissionReason?: string;
  permissionRule?: string;
  status?: string;
  /** When the driver first heard of the call, ISO 8601; absent in turns stored before times were recorded (docs/harness.md). */
  startedAt?: string;
  /** When its agent said that a call it had announced as `pending` runs; absent when it never told the two apart. */
  begunAt?: string;
  /** When the call first reached a final status (`completed` or `failed`); absent when it never did. */
  endedAt?: string;
  /** When the permission policy answered the agent's request for this call. */
  permissionAt?: string;
}

/**
 * The prices an estimated cost was computed from, in US dollars per million tokens, kept with the
 * estimate so that a later change to the price table does not rewrite what a turn was estimated
 * at. `source` is `default` for a price of the runtime version that wrote it and `config` for one
 * the machine config set. See `src/harness/prices.ts` and docs/config.md.
 */
export interface EstimatePrices {
  /** The model id the price was matched under, which need not be the turn's `model`. */
  model: string;
  source: "default" | "config";
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
}

/**
 * What an agent reported about a turn. Its `costUsd` is never estimated over; `estimatedCostUsd` is
 * the runtime's own figure. A turn with neither is "not reported", never zero (docs/events.md).
 */
export interface TurnUsage {
  /** Every input token of the turn, cached reads and cache writes included. */
  inputTokens?: number;
  outputTokens?: number;
  /** Part of `inputTokens`: tokens read from the prompt cache. */
  cachedReadTokens?: number;
  /** Part of `inputTokens`: tokens written to the prompt cache. */
  cachedWriteTokens?: number;
  /** The cost the adapter reported for this turn, in USD. */
  costUsd?: number;
  /** The total the adapter reported for the session, which `costUsd` is this turn's share of. */
  sessionCostUsd?: number;
  /** The cost the runtime estimated from the tokens above and a price, in USD. */
  estimatedCostUsd?: number;
  /** The prices `estimatedCostUsd` was computed from. */
  estimatePrices?: EstimatePrices;
}

/**
 * One window of an agent's own usage limit, as its protocol reports it (docs/harness.md, "Usage
 * limits"). A part the agent leaves out is absent.
 */
export interface LimitWindow {
  /** The agent's name for it: `plan/seven_day`. */
  id: string;
  /** The agent's words for it: `Weekly limit`. */
  label?: string;
  /** Its length, as an ISO 8601 duration: `PT5H`, `P7D`. */
  window?: string;
  /** The share of it that is used, in percent. */
  usedPercent?: number;
  /** ISO time at which it starts again. */
  resetsAt?: string;
}

export interface TurnResult {
  /** The agent's final message text for the turn. */
  text: string;
  /** True when an existing adapter session was continued or loaded for `sessionKey`. */
  resumed: boolean;
  toolCalls: ToolCallRecord[];
  usage?: TurnUsage;
  /** The windows of the agent's usage limit as it last reported them; absent when it reported none. */
  limits?: LimitWindow[];
  stopReason?: string;
  /** The adapter's session id (ACP `sessionId`) the turn ran in, when known. Logged in session events. */
  sessionId?: string;
  /** The model that answered, when the adapter reports it (else `worker.harness.model` is logged). */
  model?: string;
  reasoning?: { level: string; source: "selected" | "default" }; // absent: not reported
  conversation?: ConversationEntry[]; // what is in `TurnRequest.results`
}
/** A session opened (`new`), loaded (`load`) or kept with a changed level (`reuse`) for a turn; `reasoning` as the agent reports it. */
export type OpenedSession = Pick<TurnResult, "model" | "reasoning"> & {
  sessionId: string;
  action: "new" | "load" | "reuse";
};

/**
 * Runs agent turns. Implemented by the ACP harness layer for real agents and by the
 * scripted fake agent for deterministic tests.
 *
 * The executor's `prompt` holds only the turn's own instructions. The driver is
 * responsible for giving the agent `worker.prompt` (the worker's system prompt) when it
 * opens a session, and `replayContext` when it could not resume an earlier session.
 */
export interface AgentDriver {
  runTurn(request: TurnRequest): Promise<TurnResult>;
  /** Names the agent and the sign-in whose usage limit this worker's turns count against. Default: the harness type. */
  limitKey?(worker: EffectiveWorker): string;
  /**
   * Stop the child processes started for this task's turns; its sessions stay recorded, so a
   * later turn of the task loads or replays them. Called when a run of the task ends.
   */
  closeTask?(taskId: string): Promise<void>;
  /** Release every session and child process. */
  close(): Promise<void>;
}

export interface SessionRecord {
  /** The executor's conversation key. */
  sessionKey: string;
  /** Adapter name (`harness.type`) that owns the session. */
  adapter: string;
  /** The adapter's own session id (ACP `sessionId`). */
  sessionId: string;
  cwd: string;
  /** Number of completed turns in the session. */
  turns: number;
}

/** Maps conversation keys to adapter sessions: the state store implements it, the harness layer uses it. One per factory. */
export interface SessionTable {
  get(sessionKey: string): SessionRecord | undefined;
  put(record: SessionRecord): void;
  delete(sessionKey: string): void;
}
