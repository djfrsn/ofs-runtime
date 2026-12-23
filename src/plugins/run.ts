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

/**
 * Starts the plugin and ends it again. What goes wrong with it is in the result, never thrown.
 * Every permission its manifest asks for counts as granted: the caller has checked that.
 */
export async function runPlugin(
  plugin: PluginPackage,
  factory: FactoryIdentity,
  env: NodeJS.ProcessEnv,
  limits: PluginLimits,
): Promise<PluginRun> {
  const run: PluginRun = {};
  const from = performance.now();
  const { manifest } = plugin;
  let declared: Declarations | undefined;
  const accepted = new EventEmitter<{ register: [] }>();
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
      run.registered = declared;
      accepted.emit("register");
    },
  );
  try {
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
    await connection.within(registration, "register");
    run.startMs = Math.round(performance.now() - from);
    await connection.shutdown();
  } catch (error) {
    run.error = messageOf(error);
  } finally {
    await connection.close();
  }
  if (run.error !== undefined) run.diagnostics = connection.diagnostics();
  return run;
}
