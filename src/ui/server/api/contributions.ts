/**
 * `GET /api/contributions?factory=<id>`: what the plugins of this machine add to the pages of one
 * factory (docs/design/contributions.md). It reads what the host stored (the plugins' records in
 * `$OFS_HOME/plugins`, the factory's `extension.db`) and starts no plugin, so a plugin that is slow,
 * broken or gone costs a page nothing: its part of the answer says so, and the rest is whole.
 *
 * One address, narrowed by what a page shows, so that no page is sent a body it does not draw:
 *
 *   (nothing more)      the plugins, and each view of the factory and its pages without its body
 *   &bodies=factory     the views of the factory, with their bodies
 *   &bodies=page        the views that are pages, with their bodies
 *   &task=<task id>     the views of one task, with their bodies, and what plugins observed of it
 *   &summaries=tasks    one line of each task's views, for where tasks are listed
 *
 * The answer is parsed through its own strict schema (`contributions-types.ts`).
 */
import { checkView, COMPONENT_SET, isEmptyBody } from "../../../app/view.js";
import { addressOf } from "../../../app/place.js";
import {
  type DeliveryState,
  type ExtensionStore,
  readStore,
  type StoredRecord,
} from "../../../plugins/extension-store.js";
import type { Observation, ViewRecord } from "../../../plugins/protocol.js";
import {
  manifestNow,
  missingOf,
  suppliedTo,
} from "../../../plugins/settings-store.js";
import {
  bindingsOf,
  listPlugins,
  type PluginBinding,
  type PluginRecord,
  readLastRun,
} from "../../../plugins/store.js";
import { subscribedKey } from "../../../plugins/subscription.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import {
  type ContributedObservation,
  type ContributedPlugin,
  type ContributedSummary,
  type ContributedView,
  CONTRIBUTION_LIMITS,
  contributionsAnswer,
  type ContributionsResponse,
  CONTRIBUTIONS_VERSION,
  viewRow,
} from "./contributions-types.js";

const LIMITS = CONTRIBUTION_LIMITS;

/** A word that begins a path from the root of a disk or from a person's home. */
const ROOTED = /(?:^|[\s'"=(:])(?:\/[A-Za-z_.]|~[\\/]|[A-Za-z]:[\\/])/;

const cut = (text: string) =>
  text.length > LIMITS.words ? `${text.slice(0, LIMITS.words - 1)}…` : text;

type Delivery = NonNullable<ContributedPlugin["enabled"]>["delivery"];

function deliveryOf(given: DeliveryState): Delivery {
  const failing = given.failures > 0;
  const paused = given.pausedAt !== undefined;
  const tried = given.delivered > 0 || given.cursor !== undefined;
  const delivery: Delivery = {
    state: paused
      ? "paused"
      : failing
        ? "retrying"
        : tried
          ? "working"
          : "none",
    delivered: given.delivered,
    failures: given.failures,
  };
  if (given.lastAt !== undefined) delivery.lastAt = given.lastAt;
  if (given.lastMs !== undefined) delivery.lastMs = given.lastMs;
  if (given.pausedAt !== undefined) delivery.pausedAt = given.pausedAt;
  if (failing && !paused && given.retryAt !== undefined)
    delivery.retryAt = new Date(given.retryAt).toISOString();
  if (given.skipped !== undefined) {
    const { count, last } = given.skipped;
    delivery.skipped = { count, last: { type: last.type, at: last.at } };
    // The runtime's own sentence. One that could name a folder is left to `ofs plugin doctor`.
    if (!ROOTED.test(last.reason))
      delivery.skipped.last.reason = cut(last.reason);
  }
  return delivery;
}

/** A plugin of the machine with how it stands for this factory. */
interface Known {
  readonly record: PluginRecord;
  readonly bindings: readonly PluginBinding[];
  readonly here: PluginBinding | undefined;
}

/** A linked folder is read as it is now, as enabling and starting it do; the record's without it. */
function manifestOf({ kind, manifest }: PluginRecord, env: NodeJS.ProcessEnv) {
  if (kind === "installed") return manifest;
  try {
    return manifestNow(manifest.id, env);
  } catch {
    return manifest;
  }
}

function pluginOf(
  { record, bindings, here }: Known,
  factory: string,
  store: ExtensionStore | undefined,
  env: NodeJS.ProcessEnv,
): ContributedPlugin {
  const manifest = manifestOf(record, env);
  const about: ContributedPlugin = {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    source: record.kind === "link" ? "linked" : "installed",
    asks: [...manifest.permissions],
    subscribes: manifest.events.map(({ type, version, experimental }) => ({
      type,
      version,
      experimental: experimental === true,
    })),
    credentials: (manifest.credentials ?? []).map(({ name }) => name),
    missing: missingOf(suppliedTo(manifest, factory, env)).map(
      ({ kind, name, command }) => ({ kind, name, command }),
    ),
    elsewhere: bindings.length - (here === undefined ? 0 : 1),
  };
  if (here === undefined) return about;
  const asked = [
    ...manifest.permissions.filter((p) => !here.permissions.includes(p)),
    ...manifest.events
      .map(subscribedKey)
      .filter((key) => !here.events.includes(key)),
  ];
  const declared = readLastRun(manifest.id, factory, env)?.registered;
  const groups = new Set(declared?.measures?.map(({ group }) => group));
  about.enabled = {
    since: here.at,
    permissions: [...here.permissions],
    asksMore: asked.length > 0,
    delivery: deliveryOf(
      store?.delivery(manifest.id) ?? { delivered: 0, failures: 0 },
    ),
    declares: (declared?.views ?? []).map(({ id, attach, title }) => ({
      id,
      attach,
      title,
    })),
    ...(groups.size > 0 && { groups: [...groups] }),
  };
  return about;
}

const isView = (record: StoredRecord["record"]): record is ViewRecord =>
  record.record === "view";
const isObservation = (record: StoredRecord["record"]): record is Observation =>
  record.record === "observation";

/** One stored view as the page is given it: checked again, since the store outlives a schema. */
function viewOf(
  plugin: string,
  { view, task, time }: ViewRecord,
  stale: boolean,
  body: boolean,
): ContributedView {
  const checked = checkView(view);
  const own = String(view.id).startsWith(`${plugin}/`);
  const entry: ContributedView = {
    plugin,
    id: String(view.id),
    attach: view.attach,
    title: cut(String(view.title)),
    state: stale ? "stale" : "fresh",
    at: time,
  };
  if (task !== undefined) entry.task = task;
  if (!checked.ok || !own) {
    entry.state = "refused";
    const problems = checked.ok
      ? [{ path: "id", message: `does not start with ${plugin}/` }]
      : checked.problems;
    entry.problems = problems
      .slice(0, LIMITS.problems)
      .map(({ path, message }) => ({ path: cut(path), message: cut(message) }));
    return entry;
  }
  entry.title = checked.view.title;
  if (checked.missing.length > 0)
    entry.missing = [...new Set(checked.missing.map(({ name }) => name))];
  // Without its body a view keeps its summary: one line, where factories are listed.
  if (body) entry.view = checked.view;
  else if (checked.view.summary !== undefined)
    entry.view = { ...checked.view, body: [] };
  return entry;
}

/** The body of a stored view that passes the check; an empty one for a view that does not. */
function checkedBody({ view }: ViewRecord) {
  const checked = checkView(view);
  return checked.ok ? checked.view.body : [];
}

/** Whether what a plugin supplied may be older than what happened: its deliveries fail. */
const failing = (plugin: ContributedPlugin | undefined) =>
  (plugin?.enabled?.delivery.failures ?? 0) > 0;

/** What was asked for. */
interface Asked {
  readonly task: string | undefined;
  readonly bodies: "factory" | "page" | undefined;
  readonly summaries: boolean;
}

function askedOf(url: URL): Asked {
  const bodies = url.searchParams.get("bodies") ?? undefined;
  if (bodies !== undefined && bodies !== "factory" && bodies !== "page")
    throw new HttpError(400, "bodies is `factory` or `page`");
  const summaries = url.searchParams.get("summaries") ?? undefined;
  if (summaries !== undefined && summaries !== "tasks")
    throw new HttpError(400, "summaries is `tasks`");
  const task = url.searchParams.get("task") ?? undefined;
  return { task, bodies, summaries: summaries !== undefined };
}

/** Whether a view that attaches so is asked for. */
const wantedBy = (asked: Asked) => (attach: string) =>
  asked.task !== undefined
    ? attach === "task"
    : asked.bodies === undefined || attach === asked.bodies;

/** The views a failing plugin declared and never supplied: the place says who does not answer. */
function unanswered(
  enabled: ReadonlyMap<string, ContributedPlugin>,
  seen: ReadonlySet<string>,
  wanted: (attach: string) => boolean,
): ContributedView[] {
  const entries: ContributedView[] = [];
  for (const plugin of enabled.values()) {
    if (!failing(plugin)) continue;
    for (const { id, attach, title } of plugin.enabled?.declares ?? [])
      if (!seen.has(id) && wanted(attach) && attach !== "task")
        entries.push({
          plugin: plugin.id,
          id,
          attach,
          title: cut(title),
          state: "unavailable",
        });
  }
  return entries;
}

/** One stored row as the entry of an answer; nothing for one that is not asked for. */
function entryOf(
  { plugin, record }: StoredRecord,
  enabled: ReadonlyMap<string, ContributedPlugin>,
  asked: Asked,
): { entry: ContributedView; empty: boolean } | undefined {
  if (!isView(record) || !wantedBy(asked)(String(record.view.attach)))
    return undefined;
  const body = asked.task !== undefined || asked.bodies !== undefined;
  const entry = viewRow.parse(
    viewOf(plugin, record, failing(enabled.get(plugin)), body),
  );
  // Empty means absent: a view with nothing in it has no place, and neither has its summary.
  const empty = entry.state !== "refused" && isEmptyBody(checkedBody(record));
  return { entry, empty };
}

/** The views to show, by id, within the limits; those of plugins that are not enabled are left. */
function viewsOf(
  store: ExtensionStore | undefined,
  plugins: readonly ContributedPlugin[],
  asked: Asked,
  answer: ContributionsResponse,
): void {
  const enabled = new Map(
    plugins.flatMap((p) => (p.enabled === undefined ? [] : [[p.id, p]])),
  );
  const stored = (
    store?.records({ task: asked.task ?? "", record: "view" }) ?? []
  ).filter(({ plugin }) => enabled.has(plugin));
  const entries: ContributedView[] = [];
  const seen = new Set<string>();
  let bytes = 0;
  for (const row of stored) {
    let found: ReturnType<typeof entryOf>;
    try {
      found = entryOf(row, enabled, asked);
    } catch {
      // A row that is no view at all: the plugin is named, and its other views are drawn.
      if (!answer.failed.includes(row.plugin)) answer.failed.push(row.plugin);
      continue;
    }
    if (found === undefined) continue;
    seen.add(found.entry.id);
    if (found.empty) continue;
    const size = JSON.stringify(found.entry.view ?? null).length;
    if (entries.length >= LIMITS.views || bytes + size > LIMITS.viewBytes) {
      answer.left.views += 1;
      continue;
    }
    bytes += size;
    entries.push(found.entry);
  }
  entries.push(...unanswered(enabled, seen, wantedBy(asked)));
  answer.views = entries.toSorted((a, b) => (a.id < b.id ? -1 : 1));
}

function summariesOf(store: ExtensionStore, enabled: ReadonlySet<string>) {
  const found: ContributedSummary[] = [];
  for (const row of store.summaries(LIMITS.summaries)) {
    if (!enabled.has(row.plugin)) continue;
    // Checked as the view's own summary is: a view with this summary and nothing else.
    const checked = checkView({
      id: row.id,
      attach: "task",
      title: "-",
      components: COMPONENT_SET,
      body: [],
      summary: JSON.parse(row.summary),
    });
    const summary = checked.ok ? checked.view.summary : undefined;
    if (summary === undefined) continue;
    found.push({
      plugin: row.plugin,
      id: row.id,
      task: row.task,
      status: summary.status,
      statistics: (summary.statistics ?? []).map(({ label, value, unit }) => ({
        label,
        value,
        ...(unit !== undefined && { unit }),
      })),
    });
  }
  return found;
}

function observationsOf(
  store: ExtensionStore,
  task: string,
  enabled: ReadonlySet<string>,
  answer: ContributionsResponse,
): void {
  const all = store.records({ task, record: "observation" });
  const shown = all.slice(-LIMITS.observations);
  answer.left.observations = all.length - shown.length;
  answer.observations = shown.flatMap(({ plugin, record }) => {
    if (!isObservation(record)) return [];
    const { id, time, kind, status, text, link } = record;
    const entry: ContributedObservation = {
      plugin,
      gone: !enabled.has(plugin),
      id,
      time,
      kind,
      status,
      text,
    };
    // A link that would leave the control room, or is no address of the web, is not passed on.
    if (link !== undefined && addressOf(link) !== undefined) entry.link = link;
    return [entry];
  });
}

/** Every plugin of the machine with its bindings; one whose files cannot be read is named. */
function knownPlugins(env: NodeJS.ProcessEnv, factory: string) {
  const known: Known[] = [];
  const failed: string[] = [];
  let records: PluginRecord[] = [];
  try {
    records = listPlugins(env);
  } catch {
    // One damaged record hides the list: `ofs plugin list` says which.
    failed.push("the plugins of this machine");
  }
  for (const record of records) {
    try {
      const bindings = bindingsOf(record.manifest.id, env);
      const here = bindings.find((bound) => bound.factory.id === factory);
      known.push({ record, bindings, here });
    } catch {
      failed.push(record.manifest.id);
    }
  }
  return { known, failed };
}

function contributions(ctx: UiContext, url: URL): ContributionsResponse {
  const { env } = ctx.home;
  const factory = url.searchParams.get("factory") ?? "";
  if (!ctx.home.registered().some((entry) => entry.id === factory))
    throw new HttpError(404, "no such factory");
  const asked = askedOf(url);
  const answer: ContributionsResponse = {
    version: CONTRIBUTIONS_VERSION,
    components: COMPONENT_SET,
    now: ctx.nowIso(),
    factory,
    plugins: [],
    views: [],
    summaries: [],
    observations: [],
    kept: [],
    failed: [],
    left: { views: 0, observations: 0 },
  };
  const { known, failed } = knownPlugins(env, factory);
  answer.failed = failed;
  const read = (store: ExtensionStore | undefined) => {
    const plugins: ContributedPlugin[] = [];
    for (const one of known) {
      try {
        plugins.push(pluginOf(one, factory, store, env));
      } catch {
        answer.failed.push(one.record.manifest.id);
      }
    }
    const enabled = new Set(
      plugins.flatMap((p) => (p.enabled === undefined ? [] : [p.id])),
    );
    viewsOf(store, plugins, asked, answer);
    const index =
      asked.task === undefined &&
      !asked.summaries &&
      asked.bodies === undefined;
    if (index) answer.plugins = plugins;
    if (store === undefined) return;
    if (asked.task !== undefined)
      observationsOf(store, asked.task, enabled, answer);
    if (asked.summaries) answer.summaries = summariesOf(store, enabled);
    if (index) {
      const installed = new Set(known.map((k) => k.record.manifest.id));
      answer.kept = store
        .counts()
        .filter(({ plugin }) => !installed.has(plugin));
    }
  };
  let stored: boolean | undefined;
  try {
    stored = readStore(factory, env, (store) => (read(store), true));
  } catch {
    // The store cannot be read: the plugins are named, and nothing of theirs is shown.
    Object.assign(answer, { views: [], summaries: [], observations: [] });
    answer.failed = [...failed, "the records of this factory"];
  }
  // A factory without a store has plugins that were never delivered anything.
  if (stored !== true) read(undefined);
  return contributionsAnswer.parse(answer);
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/contributions$/,
    handle: ({ ctx, url }) => contributions(ctx, url),
  },
];
