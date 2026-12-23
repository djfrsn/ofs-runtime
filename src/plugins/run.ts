/** One start of a plugin for one factory: `initialize`, `register`, `shutdown`. */
import { EventEmitter, once } from "node:events";
import { z } from "zod";
import { PluginConnection, type PluginLimits } from "./connection.js";
import { checkDeclarations } from "./declarations.js";
import { messageOf, PluginError } from "./errors.js";
import type { PluginPackage } from "./manifest.js";
import {
  API_VERSION,
  type Declarations,
  type FactoryIdentity,
} from "./protocol.js";

export interface PluginRun {
  /** From the start of the process to its declarations being accepted. */
  startMs?: number;
  registered?: Declarations;
  error?: string;
  /** With an error: the end of the plugin's standard error. */
  diagnostics?: string;
}

/** A started plugin whose declarations the host accepted. */
export interface PluginSession {
  readonly connection: PluginConnection;
  readonly registered: Declarations;
}

/** What `openPlugin` is told beside the plugin. */
export interface SessionOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly limits: PluginLimits;
  /** As the connection's: false when the host's signals are its own. */
  readonly endWithHost?: boolean;
}

/**
 * Starts the plugin and takes it through `initialize` and `register`. Every permission its
 * manifest asks for counts as granted: the caller has checked that. The caller closes the
 * connection, also when this throws: it is then on the error.
 */
export async function openPlugin(
  plugin: PluginPackage,
  factory: FactoryIdentity,
  { env, limits, endWithHost = true }: SessionOptions,
  opened: (connection: PluginConnection) => void = () => undefined,
): Promise<PluginSession> {
  const { manifest } = plugin;
  let declared: Declarations | undefined;
  const accepted = new EventEmitter<{ register: [Declarations] }>();
  const registration = once(accepted, "register");
  const connection = new PluginConnection(
    plugin,
    env,
    limits,
    (method, params) => {
      if (method !== "register")
        throw new PluginError(
          `called ${JSON.stringify(method)}, which is no operation of the host`,
        );
      if (declared !== undefined) throw new PluginError("registered twice");
      declared = checkDeclarations(params, manifest);
      accepted.emit("register", declared);
    },
    endWithHost,
  );
  opened(connection);
  const { messageBytes, requestMs, graceMs } = limits;
  await connection.request(
    "initialize",
    {
      apiVersion: API_VERSION,
      factory: { id: factory.id, name: factory.name },
      permissions: manifest.permissions,
      limits: { messageBytes, requestMs, graceMs },
    },
    z.object({ apiVersion: z.literal(API_VERSION) }),
  );
  const [registered] = await connection.within(registration, "register");
  return { connection, registered };
}

/** Starts the plugin and ends it again. What goes wrong with it is in the result, never thrown. */
export async function runPlugin(
  plugin: PluginPackage,
  factory: FactoryIdentity,
  env: NodeJS.ProcessEnv,
  limits: PluginLimits,
): Promise<PluginRun> {
  const run: PluginRun = {};
  const from = performance.now();
  let connection: PluginConnection | undefined;
  try {
    const session = await openPlugin(plugin, factory, { env, limits }, (c) => {
      connection = c;
    });
    run.registered = session.registered;
    run.startMs = Math.round(performance.now() - from);
    await session.connection.shutdown();
  } catch (error) {
    run.error = messageOf(error);
  } finally {
    await connection?.close();
  }
  if (run.error !== undefined)
    run.diagnostics = connection?.diagnostics() ?? "";
  return run;
}
