/** One start of a plugin for one factory: `initialize`, `register`, `shutdown`. */
import { EventEmitter, once } from "node:events";
import { z } from "zod";
import { PluginConnection, type PluginLimits } from "./connection.js";
import { checkDeclarations } from "./declarations.js";
import type { JsonObject } from "../model/types.js";
import { messageOf, PluginError } from "./errors.js";
import type { PluginManifest, PluginPackage } from "./manifest.js";
import { checkQuery } from "./own-records.js";
import {
  API_VERSION,
  type Declarations,
  type FactoryIdentity,
  type RecordPage,
  type RecordQuery,
  type SettingValue,
} from "./protocol.js";
import { Secrets } from "../model/secrets.js";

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
  /** The values of its settings, by name. */
  readonly settings: Readonly<Record<string, SettingValue>>;
  /** The values of its credentials, by name: for a delivery or a job only. */
  readonly credentials?: Readonly<Record<string, string>>;
  /** Reads the plugin's own records for `records.read`: for a delivery or a job only. */
  readonly records?: (query: RecordQuery) => RecordPage;
}

/** The answer to `records.read`, still to be made; throws when the plugin may not ask. */
function readingFor(
  { permissions }: PluginManifest,
  params: unknown,
  records: SessionOptions["records"],
): () => RecordPage {
  if (!permissions.includes("storage:own"))
    throw new PluginError(
      "called records.read, which needs the permission storage:own",
    );
  if (records === undefined)
    throw new PluginError(
      "called records.read, which the host answers only while the plugin runs for a delivery or a job",
    );
  const query = checkQuery(params);
  return () => records(query);
}

/** The parameters of `initialize`. A plugin that declares no setting and no credential is told of none. */
function toldAtStart(
  manifest: PluginManifest,
  factory: FactoryIdentity,
  { limits, settings, credentials }: SessionOptions,
): JsonObject {
  const { messageBytes, requestMs, graceMs } = limits;
  const told: JsonObject = {
    apiVersion: API_VERSION,
    factory: { id: factory.id, name: factory.name },
    permissions: manifest.permissions,
    limits: { messageBytes, requestMs, graceMs },
  };
  if (manifest.settings !== undefined) told["settings"] = { ...settings };
  if (manifest.credentials !== undefined && credentials !== undefined)
    told["credentials"] = { ...credentials };
  return told;
}

/**
 * Starts the plugin and takes it through `initialize` and `register`. Every permission its
 * manifest asks for counts as granted: the caller has checked that. The caller closes the
 * connection, also when this throws: it is then on the error.
 */
export async function openPlugin(
  plugin: PluginPackage,
  factory: FactoryIdentity,
  options: SessionOptions,
  opened: (connection: PluginConnection) => void = () => undefined,
): Promise<PluginSession> {
  const { env, limits, endWithHost = true, credentials, records } = options;
  const { manifest } = plugin;
  let declared: Declarations | undefined;
  const accepted = new EventEmitter<{ register: [Declarations] }>();
  const registration = once(accepted, "register");
  const connection = new PluginConnection(
    plugin,
    env,
    limits,
    (method, params) => {
      if (method === "records.read" && declared !== undefined)
        return readingFor(manifest, params, records);
      if (method === "records.read")
        throw new PluginError("called records.read before it had registered");
      if (method !== "register")
        throw new PluginError(
          `called ${JSON.stringify(method)}, which is no operation of the host`,
        );
      if (declared !== undefined) throw new PluginError("registered twice");
      declared = checkDeclarations(params, manifest);
      accepted.emit("register", declared);
      return undefined;
    },
    { endWithHost, secrets: new Secrets(credentials) },
  );
  opened(connection);
  await connection.request(
    "initialize",
    toldAtStart(manifest, factory, options),
    z.object({ apiVersion: z.literal(API_VERSION) }),
  );
  const [registered] = await connection.within(registration, "register");
  return { connection, registered };
}

/** Starts the plugin and ends it again. What goes wrong with it is in the result, never thrown. */
export async function runPlugin(
  plugin: PluginPackage,
  factory: FactoryIdentity,
  options: Pick<SessionOptions, "env" | "limits" | "settings">,
): Promise<PluginRun> {
  const run: PluginRun = {};
  const from = performance.now();
  let connection: PluginConnection | undefined;
  try {
    const session = await openPlugin(plugin, factory, options, (c) => {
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
