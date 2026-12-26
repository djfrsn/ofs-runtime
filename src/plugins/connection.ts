/**
 * One plugin process and the JSON-RPC 2.0 spoken with it: one message per line, on its standard
 * input and output. The first thing that goes wrong (it ends, it writes what is no message, a
 * message is too large) fails every wait of the host, and nothing it writes after that is read.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { setImmediate } from "node:timers/promises";
import { z } from "zod";
import type { Json, JsonObject } from "../model/types.js";
import { messageOf, PluginError } from "./errors.js";
import type { PluginPackage } from "./manifest.js";
import type { RecordPage } from "./protocol.js";
import { Secrets } from "../model/secrets.js";

export interface PluginLimits {
  /** The most bytes of one message, without its line break. */
  readonly messageBytes: number;
  /** How long the plugin may take for each request, and to register. */
  readonly requestMs: number;
  /** How long it may take to end once it is asked to; then it is killed. */
  readonly graceMs: number;
  /** How much of the end of its standard error is kept. */
  readonly diagnosticsBytes: number;
  /** How long the source of a credential may take to give it. */
  readonly sourceMs: number;
}

export const PLUGIN_LIMITS: PluginLimits = {
  messageBytes: 1024 * 1024,
  requestMs: 10_000,
  graceMs: 5_000,
  diagnosticsBytes: 8 * 1024,
  sourceMs: 10_000,
};

/** How long the pipes of a process that ended may stay open (something it started holds them). */
const PIPES_MS = 1_000;

/**
 * Every variable the host passes on when it has it: the locale, the time zone, the folder for
 * temporary files and where Windows is. The system adds its own to these: on Windows libuv copies
 * `PATH`, the user's folder and name and a few more from the host (docs/plugins.md, "The protocol").
 */
const PASSED_ON: readonly string[] = [
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "TMPDIR",
  "TEMP",
  "TMP",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
];

function pluginEnv(parent: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  // Windows reads names without regard to case, and writes `SystemRoot`.
  for (const [name, value] of Object.entries(parent))
    if (PASSED_ON.includes(name.toUpperCase())) env[name] = value;
  return env;
}

const Rpc = z.literal("2.0");
const messageSchema = z.union([
  z.strictObject({
    jsonrpc: Rpc,
    id: z.union([z.string(), z.number()]).exactOptional(),
    method: z.string(),
    params: z.unknown().optional(),
  }),
  z.strictObject({
    jsonrpc: Rpc,
    id: z.number(),
    error: z.object({ code: z.number(), message: z.string() }),
  }),
  z.strictObject({ jsonrpc: Rpc, id: z.number(), result: z.json() }),
]);

/**
 * Takes a request of the plugin; throws a `PluginError` to refuse it, which ends the session. What
 * it returns makes the answer, in a turn of its own; without it the answer is `null`, at once.
 */
type OnRequest = (
  method: string,
  params: unknown,
) => (() => RecordPage) | undefined;

/** The most requests of a plugin that wait for such an answer: each may be large. */
const UNANSWERED = 16;

/** What a connection may be told beside the plugin. */
interface ConnectionOptions {
  /** False in a host that ends by its own rules (the runner): its signals are left to it. */
  readonly endWithHost?: boolean;
  /** The credentials the plugin is handed. */
  readonly secrets?: Secrets;
}

interface Waiting {
  answered(result: Json): void;
  refused(message: string): void;
}

/** An answer to the plugin that holds records. */
interface Answered {
  readonly jsonrpc: "2.0";
  readonly id: string | number;
  readonly result: RecordPage;
}

interface Ended {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}

const NEW_LINE = 10;

/** The signals that end the host; it takes the plugin with it. */
const ENDING: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

const endText = ({ code, signal }: Ended): string =>
  signal === null
    ? `ended with exit code ${String(code)}`
    : `was ended by ${signal}`;

/** Credentials are hidden before the line is cut, which could leave the half of one. */
function notProtocol(line: Buffer, secrets: Secrets): PluginError {
  const shown = Buffer.from(secrets.hide(line.toString("utf8")));
  const start = JSON.stringify(shown.toString("utf8", 0, 80));
  return new PluginError(
    `wrote something on standard output that is no protocol message: ${start}${shown.length > 80 ? "…" : ""}`,
  );
}

export class PluginConnection {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly limits: PluginLimits;
  private readonly onRequest: OnRequest;
  /** The signals on which this host ends, and takes the plugin with it. */
  private readonly signals: readonly NodeJS.Signals[];
  private readonly waiting = new Map<number, Waiting>();
  private readonly ended: Promise<Ended>;
  private readonly failure: Promise<never>;
  private fail: (why: PluginError) => void = () => undefined;
  private failed = false;
  /** Whether it answered `shutdown`, so that its end is no failure by itself. */
  private finished = false;
  private lastId = 0;
  private line: Buffer[] = [];
  private lineBytes = 0;
  private stderr = Buffer.alloc(0);
  /** When the grace period ends, once the plugin was asked to end. */
  private killAt: number | undefined;
  private readonly secrets: Secrets;
  /** The answers that are made one after the other, and how many are not sent yet. */
  private answering: Promise<void> = Promise.resolve();
  private unanswered = 0;

  constructor(
    plugin: PluginPackage,
    env: NodeJS.ProcessEnv,
    limits: PluginLimits,
    onRequest: OnRequest,
    { endWithHost = true, secrets = new Secrets() }: ConnectionOptions = {},
  ) {
    this.limits = limits;
    this.secrets = secrets;
    this.onRequest = onRequest;
    this.failure = new Promise((_, reject) => {
      this.fail = (why) => {
        this.failed = true;
        reject(why);
      };
    });
    // Nobody may be waiting when it fails; the next wait then sees it.
    this.failure.catch(() => undefined);
    this.signals = endWithHost ? ENDING : [];
    // Before the start: a signal that comes during it would end the host and leave the plugin.
    for (const signal of this.signals) process.once(signal, this.stop);
    try {
      this.child = spawn(process.execPath, [plugin.entry], {
        cwd: plugin.root,
        env: pluginEnv(env),
        stdio: "pipe",
        windowsHide: true,
      });
    } catch (error) {
      this.ignoreSignals();
      throw error;
    }
    // A plugin that has ended cannot be written to; that it ended is what is reported.
    this.child.stdin.on("error", () => undefined);
    this.child.stdout.on("data", (chunk: Buffer) => this.read(chunk));
    this.child.stderr.on("data", (chunk: Buffer) => {
      const all = Buffer.concat([this.stderr, chunk]);
      this.stderr = all.subarray(-limits.diagnosticsBytes);
    });
    this.ended = this.watchEnd();
  }

  private readonly stop = (signal: NodeJS.Signals): void => {
    this.child.kill("SIGKILL");
    process.kill(process.pid, signal);
  };

  private ignoreSignals(): void {
    for (const signal of this.signals) process.off(signal, this.stop);
  }

  /** The end of what the plugin wrote on its standard error. */
  diagnostics(): string {
    return this.stderr.toString("utf8");
  }

  /** Sends a request and waits for its answer, read with `schema`. */
  request<S extends z.ZodType>(
    method: string,
    params: JsonObject,
    schema: S,
    ms = this.limits.requestMs,
  ): Promise<z.output<S>> {
    this.lastId += 1;
    const id = this.lastId;
    const answer = new Promise<z.output<S>>((resolve, reject) => {
      this.waiting.set(id, {
        answered: (result) => {
          const read = schema.safeParse(result);
          if (read.success) resolve(read.data);
          else
            reject(
              new PluginError(`answered ${method} with something unexpected`),
            );
        },
        refused: (message) =>
          reject(new PluginError(`refused ${method}: ${message}`)),
      });
    });
    this.send({ jsonrpc: "2.0", id, method, params });
    return this.within(answer, `answer ${method}`, ms);
  }

  /** Waits for `work` until the deadline, or until the plugin fails. */
  async within<T>(
    work: Promise<T>,
    what: string,
    ms = this.limits.requestMs,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new PluginError(`did not ${what} within ${ms} ms`)),
        ms,
      );
    });
    try {
      return await Promise.race([work, this.failure, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Asks the plugin to end and waits until it has, all within the grace period. */
  async shutdown(): Promise<void> {
    const { graceMs } = this.limits;
    this.killAt = Date.now() + graceMs;
    await this.request("shutdown", {}, z.json(), graceMs);
    this.finished = true;
    const ended = await this.endedInTime();
    // What it wrote after its answer is held to the protocol too.
    if (this.failed) await this.failure;
    if (ended === undefined)
      throw new PluginError(
        `answered shutdown and did not end within ${graceMs} ms`,
      );
    if (ended.code !== 0)
      throw new PluginError(`${endText(ended)} after shutdown`);
  }

  /** Leaves no plugin process behind: closes its input, and kills it when the grace period is over. */
  async close(): Promise<void> {
    // Whoever still waits for an answer gets none.
    if (!this.failed) this.fail(new PluginError("was ended by the host"));
    this.killAt ??= Date.now() + this.limits.graceMs;
    this.child.stdin.end();
    if ((await this.endedInTime()) !== undefined) return;
    this.child.kill("SIGKILL");
    await this.ended;
  }

  private async endedInTime(): Promise<Ended | undefined> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<undefined>((resolve) => {
      const left = (this.killAt ?? 0) - Date.now();
      timer = setTimeout(() => resolve(undefined), Math.max(0, left));
    });
    try {
      return await Promise.race([this.ended, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private watchEnd(): Promise<Ended> {
    const { child } = this;
    return new Promise((resolve) => {
      let pipes: NodeJS.Timeout | undefined;
      const done = (ended: Ended, why?: string) => {
        clearTimeout(pipes);
        this.ignoreSignals();
        if (!this.failed && (!this.finished || this.lineBytes > 0))
          this.fail(this.endProblem(ended, why));
        child.stdout.destroy();
        child.stderr.destroy();
        resolve(ended);
      };
      child.on("error", (error) => {
        // Also raised when a signal could not be sent; the process is then still there.
        if (child.pid === undefined)
          done({ code: null, signal: null }, `did not start: ${error.message}`);
      });
      child.on("exit", (code, signal) => {
        pipes = setTimeout(() => done({ code, signal }), PIPES_MS);
      });
      child.on("close", (code, signal) => done({ code, signal }));
    });
  }

  private endProblem(ended: Ended, why: string | undefined): PluginError {
    if (this.lineBytes > 0)
      return notProtocol(Buffer.concat(this.line), this.secrets);
    return new PluginError(
      why ?? `${endText(ended)} before the host was done with it`,
    );
  }

  /** `sent` is called once the message has left the host, or cannot any more. */
  private send(
    message: JsonObject | Answered,
    sent: () => void = () => undefined,
  ): void {
    if (this.child.stdin.writable)
      this.child.stdin.write(`${JSON.stringify(message)}\n`, () => sent());
    else sent();
  }

  private read(chunk: Buffer): void {
    let rest = chunk;
    while (!this.failed && rest.length > 0) {
      const end = rest.indexOf(NEW_LINE);
      const part = end === -1 ? rest : rest.subarray(0, end);
      this.line.push(part);
      this.lineBytes += part.length;
      if (this.lineBytes > this.limits.messageBytes) {
        this.line = [];
        const { messageBytes } = this.limits;
        this.fail(
          new PluginError(
            `sent a message over the limit of ${messageBytes} bytes`,
          ),
        );
        return;
      }
      if (end === -1) return;
      const line = Buffer.concat(this.line);
      this.line = [];
      this.lineBytes = 0;
      this.take(line);
      rest = rest.subarray(end + 1);
    }
  }

  private take(line: Buffer): void {
    let given: unknown;
    try {
      given = JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(line));
    } catch {
      this.fail(notProtocol(line, this.secrets));
      return;
    }
    const read = messageSchema.safeParse(given);
    if (!read.success) {
      this.fail(notProtocol(line, this.secrets));
      return;
    }
    const message = read.data;
    // The host may keep any of it. An error is only repeated, with the value hidden (below).
    const leaked =
      "error" in message ? undefined : this.secrets.within(message);
    if (leaked !== undefined) {
      this.fail(
        new PluginError(
          `sent a message that holds the value of the credential ${leaked}; no record, checkpoint or other message may, and nothing of this one was kept`,
        ),
      );
      return;
    }
    if ("method" in message) {
      this.answer(message.id, message.method, message.params);
      return;
    }
    const waiting = this.waiting.get(message.id);
    this.waiting.delete(message.id);
    if (waiting === undefined)
      this.fail(new PluginError("answered a request the host did not make"));
    else if ("error" in message)
      waiting.refused(this.secrets.hide(message.error.message));
    else waiting.answered(message.result);
  }

  private answer(
    id: string | number | undefined,
    method: string,
    params: unknown,
  ): void {
    try {
      const work = this.onRequest(method, params);
      if (id === undefined) return;
      if (work === undefined) this.send({ jsonrpc: "2.0", id, result: null });
      else this.answerInTurn(id, work);
    } catch (error) {
      this.refuse(id, error);
    }
  }

  private refuse(id: string | number | undefined, error: unknown): void {
    const message = messageOf(error);
    if (id !== undefined)
      this.send({ jsonrpc: "2.0", id, error: { code: -32600, message } });
    this.fail(new PluginError(message));
  }

  /**
   * Makes and sends an answer once the plugin took the ones before it, and after a turn of the
   * host's other work: a plugin that asks without end neither fills the host's memory nor holds up
   * the tasks beside it.
   */
  private answerInTurn(id: string | number, work: () => RecordPage): void {
    if (this.unanswered === UNANSWERED)
      throw new PluginError(
        `asked for more than ${UNANSWERED} answers at once; it has to wait for one before it asks for the next`,
      );
    this.unanswered += 1;
    this.answering = this.answering.then(async () => {
      await setImmediate();
      if (this.failed) return;
      try {
        const result = work();
        await new Promise<void>((resolve) =>
          this.send({ jsonrpc: "2.0", id, result }, resolve),
        );
        this.unanswered -= 1;
      } catch (error) {
        this.refuse(id, error);
      }
    });
  }
}
