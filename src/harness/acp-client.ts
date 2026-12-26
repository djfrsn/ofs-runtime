/**
 * One ACP agent process: spawned from an adapter config, spoken to over stdio with the
 * SDK's client-side connection. It initializes, opens and loads sessions, runs prompt turns
 * with a timeout and cancellation, answers permission requests through a callback, and shuts
 * the process (and its process group) down.
 *
 * The client advertises no file-system, terminal, elicitation or terminal-auth capabilities:
 * the agent works on the real file system itself, and nothing it sends can wait for a human.
 */
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { z } from "zod";
import {
  client as acpClient,
  ndJsonStream,
  RequestError,
  type AgentCapabilities,
  type AuthMethod,
  type ClientConnection,
  type ContentBlock,
  type LoadSessionRequest,
  type LoadSessionResponse,
  type NewSessionRequest,
  type NewSessionResponse,
  type PromptResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionNotification,
} from "@agentclientprotocol/sdk";
import type { StartedAgent } from "./agent-watch.js";
import { checkInitializeCapabilities } from "./capabilities.js";
import type { AdapterCapabilities } from "./adapters.js";
import { describeError, HarnessError } from "./errors.js";
import { QUOTA_STATUS, quotaWindows } from "./limits.js";
import type { TurnCut } from "../model/turn-cut.js";
import { packageVersion } from "../runtime/version.js";
import { promptOn } from "./refusals.js";
import {
  DEFAULT_STALL_SECONDS,
  type LimitWindow,
  type TurnLimits,
} from "../model/types.js";
import {
  cutMessage,
  describeUpdate,
  watchTurn,
  type Activity,
} from "./turn-watch.js";

/** How long `close` waits for the watch to end what an agent that exited left in its group. */
const CLEARED_WAIT_MS = 3000;

/** JSON-RPC error code ACP uses for `auth_required`. */
const AUTH_REQUIRED = -32000;
/** JSON-RPC error code ACP uses for `resource_not_found`. */
const RESOURCE_NOT_FOUND = -32002;

/**
 * Exact sentinels only: the Claude CLI's "Please run /login" message (the Claude adapter
 * turns it into `auth_required`, older adapters pass it through as text) and the SDK's
 * `auth_required` message. A broader pattern would misread ordinary answers about 401s.
 */
const AUTH_TEXT = /Please run \/login|^Authentication required\b/;

export interface SessionHandlers {
  onUpdate(notification: SessionNotification): void;
  onPermission(
    request: RequestPermissionRequest,
  ): RequestPermissionResponse | Promise<RequestPermissionResponse>;
}

export interface AcpProcessOptions {
  /** Adapter name (`harness.type`), for errors. */
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  /** Capabilities the adapter config declares; checked against `initialize`. */
  declared?: AdapterCapabilities;
  /** Timeout for `initialize`, `session/new`, `session/load` and config requests. Default 120 s. */
  requestTimeoutMs?: number;
  /** How long to wait for a cancelled prompt to return before the process is killed. Default 10 s. */
  cancelGraceMs?: number;
}

/** Why a running turn was interrupted: a limit cut it (`cut`), or the caller aborted it. */
interface Interruption {
  code: "timeout" | "cancelled";
  message: string;
  cut?: TurnCut;
}

export interface PromptOptions {
  signal?: AbortSignal;
  /** Limits of this turn. Default: the built-in stall limit and no hard limit on wall time. */
  limits?: TurnLimits;
  /** What to send when the agent ended its turn too early (`refusals.ts`); nothing when it did not. */
  goOn?: () => string | undefined;
}

/** The `initialize` answer of an agent that takes a message during a turn. */
const takesMessagesSchema = z.object({
  _meta: z.object({ steering: z.object({ supported: z.literal(true) }) }),
});

/** The answer to `_session/steering`. */
const steeringAnswerSchema = z.object({ outcome: z.string() });

/** An error object that carries a numeric JSON-RPC `code`. */
const codedErrorSchema = z.object({ code: z.number() });

function isRequestError(error: unknown): error is RequestError {
  return (
    error instanceof RequestError || codedErrorSchema.safeParse(error).success
  );
}

/** True when an error from the agent says the user is not signed in. */
export function isAuthError(error: unknown): boolean {
  if (isRequestError(error) && error.code === AUTH_REQUIRED) return true;
  return AUTH_TEXT.test(describeError(error));
}

/** True when the agent's turn text is only a sign-in complaint. */
export function isAuthText(text: string): boolean {
  return text.trim().length < 300 && AUTH_TEXT.test(text.trim());
}

function isNotFound(error: unknown): boolean {
  return isRequestError(error) && error.code === RESOURCE_NOT_FOUND;
}

export function authError(name: string, cause?: unknown): HarnessError {
  return new HarnessError(
    "auth-required",
    name,
    `Agent \`${name}\` is not signed in. Sign in to that agent yourself (for example by running it once interactively and logging in, or with its own token setup command); the runtime never signs in and never stores credentials.`,
    cause === undefined ? undefined : { cause },
  );
}

export class AcpAgentProcess {
  readonly name: string;
  agentCapabilities: AgentCapabilities | undefined;
  authMethods: AuthMethod[] = [];
  /** The agent says it takes a message during a turn (`steer`). */
  canSteer = false;
  /** The windows of the agent's usage limit as it last sent them (`quota/status_update`). */
  limits: LimitWindow[] = [];

  private readonly child: ChildProcessWithoutNullStreams;
  private readonly cleared: Promise<void>;
  private readonly connection: ClientConnection;
  private readonly sessions = new Map<string, SessionHandlers>();
  /**
   * The last `config_option_update` of a session no handler was attached to yet: an agent may
   * announce its settings right after it answers `session/new`, before the driver attaches; the
   * update is handed to the handlers `attach` installs (405).
   */
  private readonly unclaimed = new Map<string, SessionNotification>();
  /** Per session, the last thing the agent sent; the running turn's stall clock reads it. */
  private readonly activity = new Map<string, Activity>();
  private readonly requestTimeoutMs: number;
  private readonly cancelGraceMs: number;
  private exitInfo:
    | { code: number | null; signal: NodeJS.Signals | null }
    | undefined;
  private readonly exitPromise: Promise<void>;
  private stderrTail = "";
  private closing = false;
  private closed: Promise<void> | undefined;

  private constructor(
    options: AcpProcessOptions,
    { child, cleared }: StartedAgent,
  ) {
    this.name = options.name;
    this.child = child;
    this.cleared = cleared;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 120_000;
    this.cancelGraceMs = options.cancelGraceMs ?? 10_000;
    this.exitPromise = new Promise((resolve) => {
      child.once("exit", (code, signal) => {
        this.exitInfo = { code, signal };
        this.connection.close(this.exitError());
        resolve();
      });
    });
    // Drain stderr so the child never blocks on a full pipe. Kept only in memory, never logged.
    child.stderr.on("data", (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString("utf8")).slice(-4096);
    });
    child.stdin.on("error", () => {
      // EPIPE after the child exited; reported through the exit handler.
    });
    const stream = ndJsonStream(
      Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    );
    const app = acpClient({ name: "ofs-runtime" })
      .onNotification("session/update", ({ params }) => {
        this.note(params.sessionId, describeUpdate(params.update));
        const handlers = this.sessions.get(params.sessionId);
        if (handlers) handlers.onUpdate(params);
        else if (params.update.sessionUpdate === "config_option_update")
          this.unclaimed.set(params.sessionId, params);
      })
      .onNotification(QUOTA_STATUS, quotaWindows, ({ params }) => {
        this.limits = params;
      })
      .onRequest("session/request_permission", async ({ params }) => {
        this.note(
          params.sessionId,
          `permission request for ${JSON.stringify(params.toolCall.title ?? "a tool call")}`,
        );
        const handlers = this.sessions.get(params.sessionId);
        if (!handlers) return { outcome: { outcome: "cancelled" } };
        return handlers.onPermission(params);
      });
    this.connection = app.connect(stream);
  }

  /** Spawns the adapter, runs `initialize` and checks the declared capabilities against the agent's answer. */
  static async start(options: AcpProcessOptions): Promise<AcpAgentProcess> {
    // Loaded with the first agent: a command that starts none does without it.
    const { startAgent } = await import("./agent-watch.js");
    const started = await new Promise<StartedAgent>((resolve, reject) => {
      let starting: StartedAgent;
      try {
        starting = startAgent(options);
      } catch (error) {
        reject(
          new HarnessError(
            "spawn-failed",
            options.name,
            `Could not start adapter \`${options.name}\` (${options.command}): ${describeError(error)}`,
            { cause: error },
          ),
        );
        return;
      }
      starting.child.once("error", (error) => {
        reject(
          new HarnessError(
            "spawn-failed",
            options.name,
            `Could not start adapter \`${options.name}\` (${options.command}): ${describeError(error)}`,
            { cause: error },
          ),
        );
      });
      starting.child.once("spawn", () => resolve(starting));
    });
    const agent = new AcpAgentProcess(options, started);
    try {
      const init = await agent.withTimeout(
        agent.connection.agent.request("initialize", {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: "ofs-runtime", version: packageVersion() },
        }),
        "initialize",
      );
      agent.agentCapabilities = init.agentCapabilities;
      agent.authMethods = init.authMethods ?? [];
      agent.canSteer = takesMessagesSchema.safeParse(init).success;
      if (options.declared) {
        const problems = checkInitializeCapabilities(
          options.name,
          options.declared,
          init.agentCapabilities,
        );
        if (problems.length > 0) {
          throw new HarnessError(
            "capability-mismatch",
            options.name,
            `Capability mismatch: ${problems.join("; ")}. Fix the adapter's \`capabilities\` in the machine config.`,
          );
        }
      }
      return agent;
    } catch (error) {
      const failure = await agent.fail(error, "initialize");
      await agent.close();
      throw failure;
    }
  }

  get exited(): boolean {
    return this.exitInfo !== undefined;
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  /** The last few KB of the adapter's stderr, for debugging. May contain anything the adapter printed; never logged by the runtime. */
  get stderr(): string {
    return this.stderrTail;
  }

  get canLoad(): boolean {
    return this.agentCapabilities?.loadSession === true;
  }

  /** The agent advertises `session/close`. */
  get canCloseSession(): boolean {
    return this.agentCapabilities?.sessionCapabilities?.close != null;
  }

  /**
   * Ends a session: `session/close` when the agent offers it, and the handlers are detached
   * either way. Best effort — a failure is not worth reporting, since closing the process
   * frees the session too.
   */
  async closeSession(sessionId: string): Promise<void> {
    this.detach(sessionId);
    if (this.exited || !this.canCloseSession) return;
    try {
      await this.withTimeout(
        this.connection.agent.request("session/close", { sessionId }),
        "session/close",
      );
    } catch {
      // the agent is going away anyway
    }
  }

  private exitError(): HarnessError {
    const how = this.exitInfo?.signal
      ? `signal ${this.exitInfo.signal}`
      : `exit code ${this.exitInfo?.code ?? "unknown"}`;
    return new HarnessError(
      "agent-exited",
      this.name,
      `Agent \`${this.name}\` stopped (${how}).`,
    );
  }

  /**
   * Maps an error from a request to a `HarnessError`. When the connection closed because the
   * process is exiting, waits briefly for the exit so the error names the exit status.
   */
  private async fail(error: unknown, what: string): Promise<HarnessError> {
    if (error instanceof HarnessError) return error;
    if (!this.exited && !this.closing && this.connection.signal.aborted) {
      await raceTimer(this.exitPromise, 1000, undefined);
    }
    if (this.exited && !this.closing) return this.exitError();
    if (isAuthError(error)) return authError(this.name, error);
    return new HarnessError(
      "protocol",
      this.name,
      `Agent \`${this.name}\` failed during ${what}: ${describeError(error)}`,
      { cause: error },
    );
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    what: string,
    ms = this.requestTimeoutMs,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new HarnessError(
            "timeout",
            this.name,
            `Agent \`${this.name}\` did not answer ${what} within ${Math.round(ms / 1000)} s.`,
          ),
        );
      }, ms);
    });
    try {
      return await Promise.race([promise, timeout]);
    } catch (error) {
      if (error instanceof HarnessError && error.code === "timeout")
        await this.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Routes updates and permission requests of a session to `handlers` (replacing earlier ones). */
  attach(sessionId: string, handlers: SessionHandlers): void {
    this.sessions.set(sessionId, handlers);
    const waiting = this.unclaimed.get(sessionId);
    this.unclaimed.delete(sessionId);
    if (waiting) handlers.onUpdate(waiting);
  }

  detach(sessionId: string): void {
    this.unclaimed.delete(sessionId);
    this.sessions.delete(sessionId);
    this.activity.delete(sessionId);
  }

  /** Records that the agent sent something on this session: the stall clock starts again. */
  private note(sessionId: string, what: string): void {
    const activity = this.activity.get(sessionId);
    if (!activity) return; // no turn of ours is running on this session
    activity.at = Date.now();
    activity.what = what;
  }

  async newSession(request: NewSessionRequest): Promise<NewSessionResponse> {
    try {
      return await this.withTimeout(
        this.connection.agent.request("session/new", request),
        "session/new",
      );
    } catch (error) {
      throw await this.fail(error, "session/new");
    }
  }

  /** `session/load`. Updates that replay the history arrive while this runs; attach a handler that ignores them. */
  async loadSession(request: LoadSessionRequest): Promise<LoadSessionResponse> {
    try {
      return await this.withTimeout(
        this.connection.agent.request("session/load", request),
        "session/load",
      );
    } catch (error) {
      if (isNotFound(error)) throw error;
      throw await this.fail(error, "session/load");
    }
  }

  async setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<SessionConfigOption[]> {
    try {
      const response = await this.withTimeout(
        this.connection.agent.request("session/set_config_option", {
          sessionId,
          configId,
          value,
        }),
        "session/set_config_option",
      );
      return response.configOptions;
    } catch (error) {
      throw await this.fail(error, `session/set_config_option ${configId}`);
    }
  }

  async setMode(sessionId: string, modeId: string): Promise<void> {
    try {
      await this.withTimeout(
        this.connection.agent.request("session/set_mode", {
          sessionId,
          modeId,
        }),
        "session/set_mode",
      );
    } catch (error) {
      throw await this.fail(error, `session/set_mode ${modeId}`);
    }
  }

  /**
   * Runs one `session/prompt`. The turn runs as long as the agent keeps sending; it is cut when
   * the agent goes silent for the stall limit, or at the optional hard limit on wall time. On a
   * cut or an abort it sends `session/cancel`, waits a grace period for the agent to stop, and
   * kills the process if it does not.
   */
  async prompt(
    sessionId: string,
    prompt: ContentBlock[],
    options: PromptOptions = {},
  ): Promise<PromptResponse> {
    if (this.exited) throw this.exitError();
    const limits = options.limits ?? {
      stallMs: DEFAULT_STALL_SECONDS * 1000,
    };
    const activity: Activity = { at: Date.now() };
    this.activity.set(sessionId, activity);
    const watch = watchTurn(limits, activity);
    let stop: Interruption | undefined;
    const request = promptOn(
      (blocks) =>
        this.connection.agent.request("session/prompt", {
          sessionId,
          prompt: blocks,
        }),
      prompt,
      ({ stopReason }) =>
        stop === undefined && stopReason === "end_turn"
          ? options.goOn?.()
          : undefined,
    );
    request.catch(() => undefined);
    let onAbort: (() => void) | undefined;
    const interrupted = new Promise<"interrupted">((resolve) => {
      void watch.cut.then((cut) => {
        stop = { code: "timeout", message: cutMessage(this.name, cut), cut };
        resolve("interrupted");
      });
      if (options.signal) {
        onAbort = () => {
          stop = {
            code: "cancelled",
            message: `The turn on agent \`${this.name}\` was cancelled.`,
          };
          resolve("interrupted");
        };
        if (options.signal.aborted) onAbort();
        else options.signal.addEventListener("abort", onAbort, { once: true });
      }
    });
    try {
      const first = await Promise.race([request, interrupted]);
      if (first !== "interrupted") return first;
      await this.cancel(sessionId);
      const settled = await raceTimer(
        request.then(
          () => "stopped" as const,
          () => "stopped" as const,
        ),
        this.cancelGraceMs,
        "grace-expired" as const,
      );
      if (settled === "grace-expired") await this.close();
      throw new HarnessError(
        stop?.code ?? "cancelled",
        this.name,
        stop?.message ?? "Turn interrupted.",
        stop?.cut ? { cut: stop.cut } : undefined,
      );
    } catch (error) {
      throw await this.fail(error, "session/prompt");
    } finally {
      watch.stop();
      this.activity.delete(sessionId);
      if (onAbort) options.signal?.removeEventListener("abort", onAbort);
    }
  }

  /**
   * Hands the turn that runs on this session one more message (`_session/steering`, an extension
   * the agents share). True when it went into that turn, whose `session/prompt` is then answered
   * only after it. With no turn running the agent is asked to leave the message to the runtime
   * (`promptRequired`); one that starts a turn of its own all the same has it cancelled, because
   * nothing would wait for that turn. An agent that answers `failed` (Codex) has failed the
   * request as one that answers with an error has. `onTaken` is called as the answer is read, before
   * what the agent sends after it.
   */
  async steer(
    sessionId: string,
    prompt: ContentBlock[],
    onTaken?: () => void,
  ): Promise<boolean> {
    const { outcome } = steeringAnswerSchema.parse(
      await this.connection.agent.request("_session/steering", {
        sessionId,
        prompt,
        _meta: { steering: { idleBehavior: "promptRequired" } },
      }),
    );
    if (outcome === "failed")
      throw new Error("The agent could not take the message.");
    if (outcome === "startedNewTurn") await this.cancel(sessionId);
    if (outcome !== "injected") return false;
    onTaken?.();
    return true;
  }

  /** Sends `session/cancel` and answers that session's later permission requests with `cancelled`. */
  async cancel(sessionId: string): Promise<void> {
    const handlers = this.sessions.get(sessionId);
    if (handlers) {
      this.sessions.set(sessionId, {
        onUpdate: (n) => handlers.onUpdate(n),
        onPermission: () => ({ outcome: { outcome: "cancelled" } }),
      });
    }
    if (this.exited) return;
    try {
      await this.connection.agent.notify("session/cancel", { sessionId });
    } catch {
      // The connection is closing; the caller kills the process if needed.
    }
  }

  private signal(sig: NodeJS.Signals): void {
    const pid = this.child.pid;
    if (pid === undefined || this.exited) return;
    try {
      if (process.platform !== "win32") process.kill(-pid, sig);
      else this.child.kill(sig);
    } catch {
      try {
        this.child.kill(sig);
      } catch {
        // already gone
      }
    }
  }

  /** Closes stdin, then SIGTERM, then SIGKILL (to the adapter's process group), waiting briefly between steps. */
  async close(): Promise<void> {
    this.closing = true;
    this.closed ??= this.shutdown();
    return this.closed;
  }

  private async shutdown(): Promise<void> {
    const waitExit = (ms: number) =>
      raceTimer(
        this.exitPromise.then(() => true),
        ms,
        false,
      );
    if (!this.exited) {
      this.connection.close();
      this.child.stdin.end();
      if (!(await waitExit(1500))) {
        this.signal("SIGTERM");
        if (!(await waitExit(3000))) {
          this.signal("SIGKILL");
          await waitExit(2000);
        }
      }
    }
    // The watch ends what is left of the process group (e.g. the agent CLI the adapter started).
    await raceTimer(this.cleared, CLEARED_WAIT_MS, undefined);
  }
}

/**
 * The first of `promise` and a timer of `ms` (then `fallback`). The timer keeps the event loop
 * alive while it is awaited: an unref'd timer that is the only pending thing lets Node exit in
 * the middle of the await (a CLI's top-level await then never settles, exit code 13). It is
 * cleared as soon as `promise` wins.
 */
function raceTimer<T, F>(
  promise: Promise<T>,
  ms: number,
  fallback: F,
): Promise<T | F> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<F>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
