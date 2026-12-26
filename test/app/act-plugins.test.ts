// @module-tag protection
/**
 * Disabling and enabling a plugin from the control room (docs/ui/settings.md), end to end: a real
 * plugin process, tasks run by `ofs start` with the scripted agent, and the page's own requests.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  PLUGIN_DISABLE_PATH,
  PLUGIN_ENABLE_PATH,
  SettingChanged,
} from "../../src/app/act-settings.js";
import { bindingsOf } from "../../src/plugins/store.js";
import { contributionsAnswer } from "../../src/ui/server/api/contributions-types.js";
import {
  EVERY,
  FIELDS,
  newHome,
  plugin,
  records,
  runTask,
  withPlugin,
} from "../plugins/deliver-helpers.js";
import {
  manifestOf,
  NOTHING,
  rawPlugin,
  writePlugin,
} from "../plugins/helpers.js";
import { present, useTemp } from "../runtime/helpers.js";
import { refusal, room, type Room } from "./act-helpers.js";

const temp = useTemp();
const ID = "example.counter";

const changed = async (r: Room, path: string, body: unknown) => {
  const sent = await r.act(path, body);
  expect(sent.status, sent.body).toBe(200);
  return SettingChanged.parse(JSON.parse(sent.body)).changed;
};

/** What the page is told the plugin asks for, as it sends it back when it enables it. */
async function shown(r: Room, factory: string) {
  const reply = await r.get(`/api/contributions?factory=${factory}`);
  const { plugins } = contributionsAnswer.parse(JSON.parse(reply.body));
  const { asks, subscribes, credentials } = present(plugins[0], "the plugin");
  return {
    permissions: asks,
    events: subscribes.map(({ type, version }) => `${type}@${version}`),
    credentials,
  };
}

it("stops a plugin acting for a factory, and lets it act again", async () => {
  const at = await newHome(temp);
  const file = join(temp("out"), "delivered.txt");
  await withPlugin(at, ID, plugin(`${records(file)} return { records: [] };`));
  const delivered = () =>
    existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").length : 0;
  await runTask(at);
  const first = delivered();
  expect(first).toBeGreaterThan(0);

  const r = await room(at.home);
  const which = { factory: at.factory.id, plugin: ID };
  const asks = await shown(r, at.factory.id);
  expect(asks.events).toHaveLength(EVERY.length);
  expect(await changed(r, PLUGIN_DISABLE_PATH, which)).toBe(true);
  expect(await changed(r, PLUGIN_DISABLE_PATH, which)).toBe(false);
  await runTask(at);
  expect(delivered()).toBe(first);

  expect(await changed(r, PLUGIN_ENABLE_PATH, { ...which, ...asks })).toBe(
    true,
  );
  expect(bindingsOf(ID, at.env)).toMatchObject([
    { factory: { id: at.factory.id }, permissions: FIELDS.permissions },
  ]);
  await runTask(at);
  expect(delivered()).toBeGreaterThan(first);
  const lines = readFileSync(join(at.home, "setting-changes.jsonl"), "utf8");
  expect(
    lines
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .map(({ state, to }) => `${state} ${to}`),
  ).toEqual([
    "asked disabled",
    "done disabled",
    "asked enabled",
    "done enabled",
  ]);
});

it("says what a plugin that is enabled still needs before it is started, and the command", async () => {
  const at = await newHome(temp);
  const folder = writePlugin(temp("p"), ID, rawPlugin(NOTHING), {
    permissions: ["storage:own"],
    credentials: [{ name: "token", label: "A token", for: "The test" }],
  });
  await at.ofs(["plugin", "link", folder]);
  const r = await room(at.home);
  const factory = at.factory.id;
  const missing = async () => {
    const reply = await r.get(`/api/contributions?factory=${factory}`);
    const { plugins } = contributionsAnswer.parse(JSON.parse(reply.body));
    return present(plugins[0], "the plugin").missing;
  };
  const token = {
    kind: "credential",
    name: "token",
    command: `ofs plugin set ${ID} token --from-env <variable> --factory ${factory}`,
  };
  // Known before it is enabled, so the page promises no start, and still after.
  expect(await missing()).toEqual([token]);
  const asks = await shown(r, factory);
  const which = { factory, plugin: ID };
  expect(await changed(r, PLUGIN_ENABLE_PATH, { ...which, ...asks })).toBe(
    true,
  );
  expect(await missing()).toEqual([token]);
  await at.ofs([
    "plugin",
    "set",
    ID,
    "token",
    "--from-env",
    "A_TOKEN",
    "--factory",
    factory,
  ]);
  expect(await missing()).toEqual([]);
  // A setting that was set and no longer fits what the manifest accepts is named as well.
  const orders = (options: string[]) =>
    writeFileSync(
      join(folder, "ofs-plugin.json"),
      manifestOf(ID, {
        settings: [{ name: "order", label: "Order", type: "choice", options }],
      }),
    );
  orders(["newest", "oldest"]);
  await at.ofs(["plugin", "set", ID, "order", "oldest", "--factory", factory]);
  expect(await missing()).toEqual([]);
  orders(["newest", "longest"]);
  expect(await missing()).toMatchObject([{ kind: "setting", name: "order" }]);
});

it("grants only what the person was shown, and refuses in words", async () => {
  const at = await newHome(temp);
  const folder = writePlugin(temp("p"), ID, rawPlugin(NOTHING), {
    permissions: ["storage:own"],
  });
  await at.ofs(["plugin", "link", folder]);
  const r = await room(at.home);
  const which = { factory: at.factory.id, plugin: ID };
  const asks = await shown(r, at.factory.id);
  // A linked folder is read as it is now: it asks for more than the page showed.
  writeFileSync(
    join(folder, "ofs-plugin.json"),
    manifestOf(ID, { permissions: FIELDS.permissions, events: EVERY }),
  );
  const more = await r.act(PLUGIN_ENABLE_PATH, { ...which, ...asks });
  expect(more.status, more.body).toBe(409);
  expect(refusal(more)).toMatchObject({
    error: expect.stringMatching(/asks for something else/),
    command: `ofs plugin enable ${ID} --factory ${at.factory.id}`,
  });
  expect(bindingsOf(ID, at.env)).toEqual([]);

  const gone = await r.act(PLUGIN_DISABLE_PATH, { ...which, plugin: "a.b" });
  expect(gone.status, gone.body).toBe(422);
  expect(refusal(gone).error).toMatch(/no plugin with the id a\.b/);
  const nowhere = await r.act(PLUGIN_DISABLE_PATH, {
    ...which,
    factory: "nowhere",
  });
  expect(nowhere.status).toBe(404);
});
