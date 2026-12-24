/**
 * The pull request outcomes example in the host: packed, installed into an empty home and enabled,
 * and run by `ofs start` in a process of its own. Metrics has its tab for as long as it is enabled,
 * and a delivered pull request is read from made-up GitHub answers on a loopback port.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { readRecords } from "../../src/plugins/extension-store.js";
import { ReadHome } from "../../src/runtime/read.js";
import { contributionsAnswer } from "../../src/ui/server/api/contributions-types.js";
import { pluginMeasuresAnswer } from "../../src/ui/server/api/plugin-measures-types.js";
import { taskIdFrom, useTemp } from "../runtime/helpers.js";
import { http, PAGE_ROOT, startUiServer } from "../ui/helpers.js";
import {
  builtExample,
  type Home,
  newHome,
  published,
  runTask,
} from "./deliver-helpers.js";
import { tarball } from "./helpers.js";
import { MadeUpGitHub, sha, TOKEN } from "./made-up-github.js";
import { DAY, HOUR, OUTCOMES } from "./outcomes-host.js";

const temp = useTemp();
const ENDS: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const end of ENDS.splice(0).toReversed()) await end();
});

/** A tarball of the built plugin, in the form `npm pack` gives one. */
async function packed(): Promise<string> {
  const folder = await builtExample(temp, "pull-request-outcomes");
  const file = join(temp("packed"), "outcomes.tgz");
  const names = ["ofs-plugin.json", "README.md", "dist/index.mjs"];
  const entries = names.map((name) => ({
    name: `package/${name}`,
    text: readFileSync(join(folder, name), "utf8"),
  }));
  writeFileSync(file, tarball(entries));
  return file;
}

const ON = ["--factory", "deliveries"];
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

/** Installs the packed plugin and enables it, with what it asks a person for. */
async function installed(at: Home, address?: string): Promise<void> {
  at.env["OUTCOMES_TOKEN"] = TOKEN;
  const source = ["token", "--from-env", "OUTCOMES_TOKEN"];
  await at.ofs(["plugin", "install", await packed()]);
  await at.ofs(["plugin", "set", OUTCOMES, ...source, ...ON]);
  if (address !== undefined)
    await at.ofs(["plugin", "set", OUTCOMES, "address", address, ...ON]);
  await at.ofs(["plugin", "enable", OUTCOMES, ...ON]);
}

/** Serves the control room over the home, and reads what a page of Metrics asks for. */
async function metricsOf(at: Home) {
  const from = Date.now();
  const now = () => from;
  const home = new ReadHome({ env: at.env, now });
  const server = await startUiServer({
    home,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
  });
  ENDS.push(async () => {
    await server.close();
    home.close();
  });
  const query = `factory=${at.factory.id}`;
  return {
    /** The tabs that plugins add. */
    tabs: async () => {
      const path = `/api/contributions?${query}`;
      const { body } = await http(server.port, path);
      const { plugins } = contributionsAnswer.parse(JSON.parse(body));
      return plugins.flatMap(({ enabled }) => enabled?.groups ?? []);
    },
    tab: () =>
      http(
        server.port,
        `/api/plugin-measures?${query}&plugin=${OUTCOMES}&group=Productivity`,
      ),
    /** The runtime's own numbers. */
    own: () => http(server.port, `/api/numbers?${query}`),
  };
}

/** Writes into the log that a task opened a pull request, as its delivery does. */
function writeDelivery(at: Home, task: string, url: string): void {
  const { name, path: root } = at.factory;
  const store = Store.open({ name, root }, { env: at.env });
  try {
    const opened = newEvent("deliver.pull_request", {
      visit: 1,
      attempt: 1,
      action: "opened",
      url,
      number: 1,
      base: "main",
      head: "ofs/work",
      commit: "c0ffee",
      draft: false,
    });
    const started = newEvent("deliver.started", {
      visit: 1,
      attempt: 1,
      repository: "acme-test/queued",
      remote: "origin",
      branch: "ofs/work",
      base: "main",
    });
    store.append(task, [started, opened], { runId: "r", stage: "deliver" });
  } finally {
    store.close();
  }
}

describe("the packed plugin", () => {
  it("has its tab on Metrics while it is enabled, and leaves the rest as it was", async () => {
    const at = await newHome(temp);
    await runTask(at);
    const metrics = await metricsOf(at);
    const before = await metrics.own();
    expect(before.status).toBe(200);
    expect(await metrics.tabs()).toEqual([]);

    await installed(at);
    await at.ofs(["start", "--drain"]);
    expect(await metrics.tabs()).toEqual(["Productivity"]);
    const { body } = await metrics.tab();
    const { measures } = pluginMeasuresAnswer.parse(JSON.parse(body));
    expect(measures.map(({ label }) => label)).toEqual([
      "Opened",
      "Shipped",
      "Abandoned",
      "Request to open",
      "Open to first review",
      "First review to shipped",
      "Reverted",
    ]);
    expect((await metrics.own()).body).toBe(before.body);

    await at.ofs(["plugin", "disable", OUTCOMES, ...ON]);
    expect(await metrics.tabs()).toEqual([]);
    expect((await metrics.tab()).status).toBe(404);
    expect((await metrics.own()).body).toBe(before.body);
  });

  it("reads what became of a delivered pull request, and hands over no credential", async () => {
    const github = new MadeUpGitHub();
    const { address, close } = await github.serve();
    ENDS.push(close);
    const merged = { at: ago(HOUR), sha: sha(1) };
    github.pull("acme-test/queued#1", { created: ago(DAY), merged });
    github.commit(merged.at, sha(1), "Work (#1)", "acme-test/queued@main");

    const at = await newHome(temp);
    await installed(at, address);
    const task = taskIdFrom(await at.ofs(["run", "some work", "--detach"]));
    writeDelivery(at, task, `${address}/acme-test/queued/pull/1`);
    expect(published(at).map(({ event }) => event.type)).toContain(
      "task.delivered",
    );
    await at.ofs(["start", "--drain"]);

    const records = readRecords(at.factory.id, { task }, at.env).map(
      ({ record }) => record,
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        kind: "pull-request.shipped",
        text: "acme-test/queued#1 shipped: GitHub merged it",
      }),
    );
    for (const [name, value] of [
      ["shipped", 1],
      ["reverted", 0],
    ])
      expect(records).toContainEqual(
        expect.objectContaining({ measure: `${OUTCOMES}/${name}`, value }),
      );
    expect(JSON.stringify(records)).not.toContain(TOKEN);
  });
});
