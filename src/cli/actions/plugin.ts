/** The work of `ofs plugin …`; `src/cli/commands/plugin.ts` declares the commands. */
import { resolve } from "node:path";
import {
  checkPlugins,
  WAITING_SHOWN,
  type PluginReport,
} from "../../plugins/doctor.js";
import { plain, PluginError } from "../../plugins/errors.js";
import {
  purgePlugin,
  readDelivery,
  resumeDelivery,
  type DeliveryState,
} from "../../plugins/extension-store.js";
import { jobReports, type JobReport } from "../../plugins/job-schedule.js";
import type { PluginManifest } from "../../plugins/manifest.js";
import type { Declarations } from "../../plugins/protocol.js";
import {
  bindingsOf,
  disablePlugin,
  enablePlugin,
  installPlugin,
  linkPlugin,
  listPlugins,
  packageState,
  readPlugin,
  uninstallPlugin,
  type PluginRecord,
} from "../../plugins/store.js";
import {
  manifestNow,
  missingOf,
  missingText,
  purgeSupplied,
  suppliedTo,
} from "../../plugins/settings-store.js";
import { subscribedText } from "../../plugins/subscription.js";
import { readConfig } from "../../registry/config.js";
import { findFactory } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { reportError } from "../report-error.js";
import { json } from "../shared.js";

const envOf = ({ options }: CliContext) => options.env ?? process.env;

/** Runs the work of a command and sets the exit code it returns, or that of its error. */
export async function run(
  context: CliContext,
  work: (env: NodeJS.ProcessEnv) => number | Promise<number>,
): Promise<void> {
  try {
    context.setExitCode(await work(envOf(context)));
  } catch (error) {
    // Its message may quote a manifest.
    const shown =
      error instanceof PluginError
        ? new PluginError(plain(error.message))
        : error;
    context.setExitCode(reportError(context.io, shown));
  }
}

/** As `run`, for a person only: refused before anything is read (docs/cli.md, "Who can answer a gate"). */
export function runForPerson(
  context: CliContext,
  action: string,
  work: (env: NodeJS.ProcessEnv) => string | Promise<string>,
): Promise<void> {
  return run(context, async (env) => {
    humanTerminal(context, { env }, action);
    context.io.stdout(`${await work(env)}\n`);
    return EXIT.ok;
  });
}

const absolute = ({ options }: CliContext, path: string) =>
  resolve(options.cwd ?? process.cwd(), path);

const listed = (names: readonly string[]) =>
  names.length === 0 ? "none" : names.join(", ");

const subscribes = ({ events }: Pick<PluginManifest, "events">) =>
  `subscribes to: ${listed(events.map(subscribedText))}`;

/** What the plugin is handed of a person's credentials, in words for whoever grants it. */
const credentialLines = ({
  credentials = [],
}: Pick<PluginManifest, "credentials">): string[] =>
  credentials.map(
    ({ name, label, for: purpose }) =>
      `  is handed the credential ${name} (${label}) whenever it runs for a delivery or a job, for: ${purpose}`,
  );

/** What is still missing before the plugin is started for a factory: one line, or none. */
function missingLines(
  manifest: PluginManifest,
  factory: string,
  env: NodeJS.ProcessEnv,
): string[] {
  const missing = missingOf(suppliedTo(manifest, factory, env));
  return missing.length === 0 ? [] : [plain(missingText(missing))];
}

/** How deliveries to a plugin for one factory stand, in a line. */
function deliveryText(id: string, factory: string, d: DeliveryState): string {
  const error = d.lastError === undefined ? "" : `: ${plain(d.lastError)}`;
  if (d.pausedAt !== undefined)
    return `PAUSED since ${d.pausedAt} after ${d.failures} failures in a row${error}; resume with: ofs plugin enable ${id} --factory ${factory}`;
  const last =
    d.lastAt === undefined
      ? ""
      : `, the last at ${d.lastAt} answered in ${d.lastMs ?? 0} ms`;
  const failing =
    d.failures === 0
      ? ""
      : `; ${d.failures} failed since${error}; the next try at ${new Date(d.retryAt ?? 0).toISOString()}`;
  return `${d.delivered} events delivered${last}${failing}`;
}

/** When a job last ran, how it ended and when it is due, in a line. */
function jobText(job: JobReport): string {
  const last = {
    never: "has not run yet",
    worked: `last run at ${job.startedAt} worked, in ${job.ms ?? 0} ms`,
    failed: `last run at ${job.startedAt} FAILED: ${plain(job.error ?? "")}`,
    unfinished: `last run at ${job.startedAt} has not ended: it runs now, or its runner was stopped`,
  }[job.outcome];
  const due =
    job.due === undefined
      ? "not due while the plugin is paused"
      : `due at ${job.due}`;
  return `job ${job.id}: ${last}; ${due}`;
}

/** The warning about events that were skipped: one line, or none. */
function skippedLines({ skipped }: DeliveryState): string[] {
  if (skipped === undefined) return [];
  const { count, last } = skipped;
  const events = count === 1 ? "1 event" : `${count} events`;
  return [
    `    warning: ${events} skipped that cannot be published, the last at ${last.at}: ${plain(last.id)} (${plain(last.type)}, number ${last.seq} of the log): ${plain(last.reason)}`,
  ];
}

/** What a person should see of a plugin before enabling it. */
function newPluginText(verb: string, record: PluginRecord): string {
  const { id, version, permissions } = record.manifest;
  return [
    `${verb} ${id} ${version}`,
    record.kind === "link"
      ? `  folder: ${record.path} (every start reads it as it is then)`
      : `  digest: ${record.digest}`,
    `  asks for: ${listed(permissions)}`,
    `  ${subscribes(record.manifest)}`,
    ...credentialLines(record.manifest),
    `  not enabled yet; enable it with: ofs plugin enable ${id} --factory <factory>`,
  ].join("\n");
}

export function installAction(
  context: CliContext,
  path: string,
): Promise<void> {
  return runForPerson(context, "install a plugin", (env) =>
    newPluginText("installed", installPlugin(absolute(context, path), env)),
  );
}

export function linkAction(context: CliContext, folder: string): Promise<void> {
  return runForPerson(context, "link a plugin", (env) =>
    newPluginText("linked", linkPlugin(absolute(context, folder), env)),
  );
}

export function enableAction(
  context: CliContext,
  id: string,
  selector: string,
): Promise<void> {
  return runForPerson(context, "enable a plugin", (env) => {
    const factory = findFactory(readConfig(env).factories, selector);
    const { permissions } = enablePlugin(id, factory, env);
    // Enabling again is how a person lets a paused plugin go on.
    resumeDelivery(factory.id, id, env);
    const manifest = manifestNow(id, env);
    return [
      `enabled ${id} for ${factory.name} (${factory.id}) on this machine`,
      `  granted: ${listed(permissions)}`,
      `  ${subscribes(manifest)}`,
      ...credentialLines(manifest),
      ...missingLines(manifest, factory.id, env).map((line) => `  ${line}`),
      `  try it with: ofs plugin doctor ${id}`,
    ].join("\n");
  });
}

/** The id of the factory to unbind: one the plugin is enabled for, also when it is registered no more. */
function boundFactory(
  id: string,
  selector: string,
  env: NodeJS.ProcessEnv,
): string {
  readPlugin(id, env);
  const bound = bindingsOf(id, env).map((binding) => binding.factory);
  const byId = bound.find((factory) => factory.id === selector);
  if (byId !== undefined) return byId.id;
  const byName = bound.filter((factory) => factory.name === selector);
  const [only] = byName;
  if (byName.length === 1 && only !== undefined) return only.id;
  const factory = findFactory(readConfig(env).factories, selector);
  if (!bound.some((f) => f.id === factory.id))
    throw new PluginError(
      `${id} is not enabled for ${factory.name} (${factory.id}); it is enabled for: ${listed(bound.map((f) => f.id))}`,
    );
  return factory.id;
}

export function disableAction(
  context: CliContext,
  id: string,
  selector: string,
): Promise<void> {
  return runForPerson(context, "disable a plugin", (env) => {
    const factory = boundFactory(id, selector, env);
    disablePlugin(id, factory, env);
    return `disabled ${id} for ${factory}; it stays installed`;
  });
}

export function uninstallAction(
  context: CliContext,
  id: string,
  opts: { purge?: boolean },
): Promise<void> {
  return runForPerson(context, "uninstall a plugin", async (env) => {
    const purge = opts.purge === true;
    // What an uninstalled plugin left behind can still be purged.
    const installed = listPlugins(env).some((p) => p.manifest.id === id);
    if (installed || !purge) await uninstallPlugin(id, env);
    const hadSettings = purge && purgeSupplied(id, env);
    const purged = purge ? purgePlugin(id, env) : 0;
    // Neither installed nor remembered: an id nobody knows, refused as one.
    if (!installed && !hadSettings && purged === 0) readPlugin(id, env);
    const done = installed
      ? `uninstalled ${id} and disabled it everywhere`
      : `${id} is not installed`;
    return purge
      ? `${done}; removed the ${purged} records it stored, how far it was delivered events, the checkpoints of its jobs and what was set for it`
      : `${done}; the records it stored are kept, and so are how far it was delivered events, the checkpoints of its jobs and what was set for it; remove them with: ofs plugin uninstall ${id} --purge`;
  });
}

/** A plugin as `ofs plugin list` gives it. A link is read as it is now, a copy as it was installed. */
function listedPlugin(record: PluginRecord, env: NodeJS.ProcessEnv) {
  const state =
    record.kind === "link" ? packageState(record, env) : { ok: false as const };
  const manifest = state.ok ? state.package.manifest : record.manifest;
  const { id, name, version, permissions, events, credentials } = manifest;
  const enabledFor = bindingsOf(record.manifest.id, env).map((b) => {
    const delivery = readDelivery(b.factory.id, record.manifest.id, env);
    const jobs = jobReports(record.manifest.id, b, env);
    const missing = missingOf(suppliedTo(manifest, b.factory.id, env));
    return {
      ...b.factory,
      ...(delivery && { delivery }),
      ...(jobs.length > 0 && { jobs }),
      ...(missing.length > 0 && { missing }),
    };
  });
  const about = {
    id,
    name,
    version,
    permissions,
    events,
    ...(credentials && { credentials }),
    enabledFor,
  };
  if (record.kind === "installed")
    return { ...about, kind: record.kind, digest: record.digest };
  const link = { ...about, kind: record.kind, path: record.path };
  return "problem" in state ? { ...link, problem: state.problem } : link;
}

function listText(plugin: ReturnType<typeof listedPlugin>): string {
  const from =
    plugin.kind === "link"
      ? "link, a development build that may change at any time"
      : "installed";
  const factories = plugin.enabledFor.map((f) => `${f.name} (${f.id})`);
  const lines = [
    `${plugin.id} ${plugin.version}  ${from}`,
    `  name: ${plugin.name}`,
    "digest" in plugin
      ? `  digest: ${plugin.digest}`
      : `  folder: ${plugin.path}`,
    `  asks for: ${listed(plugin.permissions)}`,
    `  subscribes to: ${listed(plugin.events.map(subscribedText))}`,
    ...credentialLines(plugin),
    `  enabled for: ${listed(factories)}`,
  ];
  for (const factory of plugin.enabledFor) {
    if (factory.missing !== undefined)
      lines.push(
        `  for ${factory.name}, ${plain(missingText(factory.missing))}`,
      );
    if (factory.delivery !== undefined)
      lines.push(
        `  deliveries for ${factory.name}: ${deliveryText(plugin.id, factory.id, factory.delivery)}`,
        ...skippedLines(factory.delivery),
      );
    for (const job of factory.jobs ?? [])
      lines.push(`  for ${factory.name}, ${jobText(job)}`);
  }
  if ("problem" in plugin) lines.push(`  problem: ${plain(plugin.problem)}`);
  return `${lines.join("\n")}\n`;
}

export function listPluginsAction(
  context: CliContext,
  opts: { json?: boolean },
): Promise<void> {
  const { io } = context;
  return run(context, (env) => {
    const plugins = listPlugins(env).map((record) => listedPlugin(record, env));
    if (opts.json) json(io, plugins);
    else if (plugins.length === 0)
      io.stdout(
        "no plugin is installed; install one with: ofs plugin install <path>\n",
      );
    else for (const plugin of plugins) io.stdout(listText(plugin));
    return EXIT.ok;
  });
}

function registeredLines(registered: Declarations): string[] {
  const { events, jobs, views, measures = [] } = registered;
  const lines = [
    `    events: ${listed(events)}`,
    `    jobs: ${listed(jobs.map((job) => `${job.id} every ${job.interval}`))}`,
    `    views: ${listed(views.map((view) => `${view.id} on a ${view.attach}`))}`,
  ];
  if (measures.length > 0)
    lines.push(
      `    measures: ${plain(listed(measures.map(({ id, group }) => `${id} under ${group}`)))}`,
    );
  return lines;
}

function factoryLines(
  report: PluginReport["factories"][number] & { id: string },
): string[] {
  const { factory, error, startMs, registered, diagnostics } = report;
  const where = `  ${factory.name} (${factory.id}): `;
  const lines: string[] = [];
  if (error === undefined) lines.push(`${where}works`);
  else lines.push(`${where}FAILED: ${plain(error)}`);
  if (startMs !== undefined) lines.push(`    started in: ${startMs} ms`);
  if (registered !== undefined) lines.push(...registeredLines(registered));
  if (report.delivery !== undefined)
    lines.push(
      `    deliveries: ${deliveryText(report.id, factory.id, report.delivery)}`,
      ...skippedLines(report.delivery),
    );
  for (const job of report.jobs ?? []) lines.push(`    ${jobText(job)}`);
  if (report.waiting !== undefined)
    lines.push(
      `    waiting to be delivered: ${report.waiting === WAITING_SHOWN ? `${WAITING_SHOWN} events or more` : `${report.waiting} events`}`,
    );
  if (error === undefined && report.lastError !== undefined) {
    const { at, message } = report.lastError;
    lines.push(`    last error: ${at}: ${plain(message)}`);
  }
  const written = (diagnostics ?? "").trimEnd();
  if (written !== "") {
    lines.push("    the end of its standard error:");
    for (const line of written.split(/\r?\n/))
      lines.push(`      ${plain(line)}`);
  }
  return lines;
}

function reportText(report: PluginReport): string {
  const { id, version, factories } = report;
  const from =
    report.kind === "link"
      ? `link to ${report.path ?? ""}, no digest to check`
      : `installed, digest ${report.digest ?? ""}`;
  const lines = [`${id} ${version}  ${from}`];
  lines.push(`  ${subscribes(report)}`);
  if (report.problem !== undefined)
    lines.push(`  problem: ${plain(report.problem)}`);
  if (factories.length === 0) lines.push("  not enabled, so not started");
  for (const factory of factories)
    lines.push(...factoryLines({ ...factory, id }));
  return `${lines.join("\n")}\n`;
}

/** Exit 1 when a plugin fails for a factory it is enabled for. */
export function pluginDoctorAction(
  context: CliContext,
  id: string | undefined,
  opts: { json?: boolean },
): Promise<void> {
  const { io, options } = context;
  return run(context, async (env) => {
    const limits = options.pluginLimits;
    const reports = await checkPlugins(id, { env, limits });
    if (opts.json) json(io, reports);
    else if (reports.length === 0) io.stdout("no plugin is installed\n");
    else for (const report of reports) io.stdout(reportText(report));
    return reports.every((report) => report.ok) ? EXIT.ok : EXIT.failed;
  });
}
