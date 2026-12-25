/**
 * The plugins of the fixture home: five synthetic ones, written here as programs that speak the
 * protocol without the SDK, installed and enabled by the host's own functions and delivered the
 * first factory's events by the host, each in a process of its own. Between them they fill every
 * place a plugin contributes to (docs/design/contributions.md) and stand in every state a page
 * must draw:
 *
 * - `example.checks`: works. A view of each task that ended, with a summary; a view of the factory,
 *   with a summary; a page of its own; an observation of every end of a task. One text holds markup.
 * - `example.quiet`: works and has nothing to show. Enabled for the second factory only.
 * - `example.broken`: its stored view is one this control room refuses.
 * - `example.slow`: answered once and fails since, until it was paused: one view from before, and
 *   one it declared and never supplied.
 * - `example.gone`: observed, and was uninstalled; what it recorded is kept.
 *
 * What a real run cannot give is written into the store afterwards: the refused view (the host
 * keeps none), the failures of `example.slow` and one skipped event of `example.checks` (through
 * the store's own `failed` and `skip`), and the times, which would otherwise be those of the build
 * and not of the fixture's clock.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PLUGIN_LIMITS } from "../../plugins/connection.js";
import { deliverPending } from "../../plugins/deliver.js";
import {
  DELIVERY_RULE,
  ExtensionStore,
} from "../../plugins/extension-store.js";
import {
  enablePlugin,
  installPlugin,
  uninstallPlugin,
} from "../../plugins/store.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { FIXTURE_NOW, MARKUP_IMAGE, MARKUP_SCRIPT } from "./manifest.js";

/** The ids of the fixture's plugins and of the views a test opens. */
const FIXTURE_PLUGINS = {
  checks: "example.checks",
  quiet: "example.quiet",
  broken: "example.broken",
  slow: "example.slow",
  gone: "example.gone",
  views: {
    task: "example.checks/task-checks",
    factory: "example.checks/health",
    page: "example.checks/overview",
    refused: "example.broken/panel",
    stale: "example.slow/sync",
    unavailable: "example.slow/backlog",
  },
} as const;

export type FixturePlugins = typeof FIXTURE_PLUGINS;

const { views: VIEW } = FIXTURE_PLUGINS;

interface ViewDeclared {
  readonly id: string;
  readonly attach: "task" | "factory" | "page";
  readonly title: string;
}

interface Synthetic {
  readonly id: string;
  readonly name: string;
  readonly permissions: readonly string[];
  readonly views: readonly ViewDeclared[];
  /** The body of a function of the delivery's `events` that returns the records. */
  readonly deliver: string;
}

const EVENTS = [
  "task.created",
  "task.delivered",
  "task.ended",
  "gate.answered",
];

/** The program of a plugin: `initialize`, `register`, `events.deliver`, `shutdown`. */
const program = ({
  views,
  deliver,
}: Synthetic) => `// A plugin of the control room's fixture home. It needs only Node.
import { createInterface } from "node:readline";
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
const VIEWS = ${JSON.stringify(views.map((view) => ({ ...view, components: 0 })))};
const view = (id, body, more = {}) => ({ ...VIEWS.find((one) => one.id === id), body, ...more });
const deliver = (events) => {
${deliver}
};
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") {
    send({ id, result: { apiVersion: 0 } });
    send({ id: "r", method: "register", params: { events: ${JSON.stringify(EVENTS)}, jobs: [], views: VIEWS } });
  } else if (method === "events.deliver") send({ id, result: { records: deliver(params.events) } });
  else if (method === "shutdown") {
    send({ id, result: null });
    process.stdin.destroy();
  }
});
`;

const ALL = ["tasks:delivery", "storage:own", "ui:contribute"];

const CHECKS: Synthetic = {
  id: FIXTURE_PLUGINS.checks,
  name: "Checks",
  permissions: ALL,
  views: [
    { id: VIEW.task, attach: "task", title: "Checks" },
    { id: VIEW.factory, attach: "factory", title: "Health of the checks" },
    { id: VIEW.page, attach: "page", title: "Checks overview" },
  ],
  deliver: `  const records = [];
  const ended = events.filter((event) => event.type === "task.ended");
  const tone = { completed: "good", failed: "bad", cancelled: "neutral" };
  for (const event of ended) {
    const name = event.task.ticket ?? event.task.id;
    records.push({
      record: "observation", id: event.id, task: event.task.id, time: event.time,
      kind: "checks.ended", status: tone[event.outcome],
      text: event.outcome === "failed"
        ? "The checks saw the task fail. ${MARKUP_SCRIPT} ${MARKUP_IMAGE.replaceAll('"', '\\"')}"
        : "The checks saw the task end: " + event.outcome,
      link: { kind: "outside", url: "https://example.invalid/checks/" + event.task.id },
    });
    records.push({
      record: "view", time: event.time, task: event.task.id,
      view: view("${VIEW.task}", [
        { type: "status", tone: tone[event.outcome], word: "Task " + event.outcome },
        { type: "keyvalue", pairs: [
          { label: "Task", value: { type: "text", text: name } },
          { label: "Ended", value: { type: "time", at: event.time } },
          { label: "Resolved by hand", value: { type: "text", text: event.resolved ? "yes" : "no" } },
          { label: "Report", value: { type: "link", text: "Open the report", to: { kind: "outside", url: "https://example.invalid/checks/" + event.task.id } } },
        ] },
        { type: "text", text: "Text from a plugin is drawn as written: ${MARKUP_SCRIPT}" },
        { type: "text", kind: "code", text: "ofs plugin records --factory " + event.factory.name + " --task " + event.task.id },
      ], { summary: {
        status: { tone: tone[event.outcome], word: "Checks " + (event.outcome === "completed" ? "passed" : "stopped") },
        statistics: [{ label: "Events seen", value: events.filter((one) => one.task.id === event.task.id).length }],
      } }),
    });
  }
  const last = events.at(-1);
  const count = (type) => events.filter((event) => event.type === type).length;
  const outcomes = ["completed", "failed", "cancelled"];
  const by = outcomes.map((outcome) => ended.filter((event) => event.outcome === outcome).length);
  records.push({
    record: "view", time: last.time,
    view: view("${VIEW.factory}", [
      { type: "grid", columns: 3, children: [
        { type: "card", children: [{ type: "stat", label: "Events delivered", value: events.length }] },
        { type: "card", children: [{ type: "stat", label: "Tasks ended", value: ended.length }] },
        { type: "card", children: [{ type: "stat", label: "Gates answered", value: count("gate.answered") }] },
      ] },
      { type: "text", text: "Counted over the last delivery, which ended with " + last.type + "." },
    ], { summary: {
      status: { tone: by[1] > 0 ? "warning" : "good", word: by[1] > 0 ? "Checks saw failures" : "Checks pass" },
      statistics: [{ label: "Tasks ended", value: ended.length }, { label: "Failed", value: by[1] }],
    } }),
  });
  records.push({
    record: "view", time: last.time,
    view: view("${VIEW.page}", [
      { type: "grid", columns: 4, children: [
        { type: "card", children: [{ type: "stat", label: "Tasks created", value: count("task.created") }] },
        { type: "card", children: [{ type: "stat", label: "Pull requests delivered", value: count("task.delivered") }] },
        { type: "card", children: [{ type: "stat", label: "Tasks ended", value: ended.length }] },
        { type: "card", children: [{ type: "stat", label: "Gates answered", value: count("gate.answered") }] },
      ] },
      { type: "section", title: "How tasks ended", children: [
        { type: "chart", title: "Tasks by how they ended", axis: "Outcome", unit: "tasks", data: { kind: "bars", categories: outcomes, series: [{ label: "Tasks", values: by }] } },
      ] },
      { type: "section", title: "Ends seen", children: [
        { type: "table", label: "The ends of tasks in the last delivery", empty: "No task ended in the last delivery",
          columns: [{ id: "task", label: "Task", type: "text" }, { id: "outcome", label: "Outcome", type: "status" }, { id: "at", label: "Ended", type: "time" }],
          rows: ended.map((event, place) => ({ id: event.task.id + "." + place, cells: {
            task: { type: "text", text: event.task.ticket ?? event.task.id },
            outcome: { type: "status", tone: tone[event.outcome], word: event.outcome },
            at: { type: "time", at: event.time },
          }, to: { kind: "inside", path: "/" + event.factory.id + "/tasks/" + event.task.id } })) },
      ] },
    ]),
  });
  return records;`,
};

const QUIET: Synthetic = {
  id: FIXTURE_PLUGINS.quiet,
  name: "Quiet",
  permissions: ALL,
  views: [{ id: "example.quiet/notes", attach: "factory", title: "Notes" }],
  deliver: "  return [];",
};

const BROKEN: Synthetic = {
  id: FIXTURE_PLUGINS.broken,
  name: "Broken view",
  permissions: ALL,
  views: [
    { id: VIEW.refused, attach: "factory", title: "Panel of a later version" },
  ],
  deliver: `  return [{ record: "view", time: events.at(-1).time, view: view("${VIEW.refused}", [{ type: "text", text: "Written for this version." }]) }];`,
};

const SLOW: Synthetic = {
  id: FIXTURE_PLUGINS.slow,
  name: "Slow sync",
  permissions: ALL,
  views: [
    { id: VIEW.stale, attach: "factory", title: "Sync with the tracker" },
    { id: VIEW.unavailable, attach: "page", title: "Backlog" },
  ],
  deliver: `  return [{ record: "view", time: events.at(-1).time, view: view("${VIEW.stale}", [
    { type: "keyvalue", pairs: [
      { label: "Tickets linked", value: { type: "number", value: events.length } },
      { label: "Last sync", value: { type: "time", at: events.at(-1).time } },
    ] },
  ], { summary: { status: { tone: "pending", word: "Syncing" } } }) }];`,
};

const GONE: Synthetic = {
  id: FIXTURE_PLUGINS.gone,
  name: "Gone",
  permissions: ["tasks:delivery", "storage:own"],
  views: [],
  deliver: `  return events.filter((event) => event.type === "gate.answered").map((event) => ({
    record: "observation", id: event.id, task: event.task.id, time: event.time,
    kind: "gone.answered", status: "neutral",
    text: "The gate " + event.gate + " was answered by a " + event.answeredBy.kind + ".",
  }));`,
};

function install(
  root: string,
  plugin: Synthetic,
  env: NodeJS.ProcessEnv,
): void {
  const folder = join(root, "plugins", plugin.id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "ofs-plugin.json"),
    `${JSON.stringify(
      {
        id: plugin.id,
        name: plugin.name,
        version: "0.1.0",
        apiVersion: 0,
        entrypoint: "./index.mjs",
        permissions: plugin.permissions,
        events: EVENTS.map((type) => ({ type, version: 1 })),
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(join(folder, "index.mjs"), program(plugin));
  installPlugin(folder, env);
}

const at = (minutesBefore: number) =>
  new Date(FIXTURE_NOW - minutesBefore * 60_000).toISOString();

/** A view written for a set of components this control room does not have the fields of. */
const REFUSED_VIEW = {
  id: VIEW.refused,
  attach: "factory",
  title: "Panel of a later version",
  components: 0,
  body: [
    { type: "text", text: "A field of a later version.", colour: "#ff0000" },
    { type: "stat", label: "Without its value" },
  ],
};

/** Every `at` of the JSON files under a folder becomes the fixture's time. */
function fixTimes(folder: string, time: string): void {
  for (const entry of readdirSync(folder, {
    withFileTypes: true,
    recursive: true,
  })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    // A package is as it was installed: its digest is of its files.
    if (entry.parentPath.split(sep).includes("package")) continue;
    const file = join(entry.parentPath, entry.name);
    const text = readFileSync(file, "utf8");
    writeFileSync(file, text.replace(/"at": "[^"]+"/g, `"at": "${time}"`));
  }
}

/**
 * Installs the fixture's plugins, has the host deliver them the events of `shop`, and leaves each
 * in its state. `docs` gets the quiet one alone.
 */
export async function makePlugins(
  root: string,
  env: NodeJS.ProcessEnv,
  { shop, docs }: { shop: RegisteredFactory; docs: RegisteredFactory },
): Promise<FixturePlugins> {
  for (const plugin of [CHECKS, QUIET, BROKEN, SLOW, GONE])
    install(root, plugin, env);
  for (const { id } of [CHECKS, BROKEN, SLOW, GONE])
    enablePlugin(id, shop, env);
  enablePlugin(QUIET.id, docs, env);
  const options = {
    env,
    limits: PLUGIN_LIMITS,
    // The whole log in one delivery, so that what a view counts does not depend on a batch's end.
    rule: { ...DELIVERY_RULE, batch: 10_000 },
    signal: new AbortController().signal,
    log: () => undefined,
  };
  await Promise.all(
    [shop, docs].map((factory) => deliverPending(factory, options)),
  );
  await uninstallPlugin(GONE.id, env);

  const store = ExtensionStore.open(shop.id, env);
  try {
    for (let failure = 0; failure < DELIVERY_RULE.failures; failure += 1)
      store.failed(
        SLOW.id,
        "did not answer events.deliver within 10000 ms",
        DELIVERY_RULE,
      );
    // One event of a later runtime that the checks were not delivered: a warning, not a failure.
    const { cursor } = store.delivery(CHECKS.id);
    if (cursor !== undefined)
      store.skip(CHECKS.id, cursor, [
        {
          id: "e-fixtureskip1",
          type: "task.completed",
          seq: 1,
          reason: "a newer runtime wrote it; upgrade ofs-runtime to read it",
        },
      ]);
  } finally {
    store.close();
  }
  const db = new DatabaseSync(
    join(env["OFS_HOME"] ?? "", "factories", shop.id, "extension.db"),
  );
  try {
    db.prepare("UPDATE records SET stored_at = ?").run(at(30));
    db.prepare(
      "UPDATE deliveries SET last_at = ?, last_ms = 4 WHERE last_at IS NOT NULL",
    ).run(at(30));
    db.prepare(
      "UPDATE deliveries SET paused_at = ?, retry_at = ? WHERE paused_at IS NOT NULL",
    ).run(at(12), FIXTURE_NOW);
    db.prepare(
      "UPDATE deliveries SET skipped = json_set(skipped, '$.last.at', ?) WHERE skipped IS NOT NULL",
    ).run(at(45));
    db.prepare(
      "UPDATE records SET body = json_set(body, '$.view', json(?)) WHERE plugin = ? AND record = 'view'",
    ).run(JSON.stringify(REFUSED_VIEW), BROKEN.id);
  } finally {
    db.close();
  }
  fixTimes(join(env["OFS_HOME"] ?? "", "plugins"), at(60 * 26));
  return FIXTURE_PLUGINS;
}
