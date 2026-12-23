/**
 * A view with its body, answered to a delivery (docs/plugins.md, "What a plugin may answer"):
 * what is kept, what replaces it and what is refused, with real plugin processes and a real runner.
 */
import { describe, expect, it } from "vitest";
import { readRecords } from "../../src/plugins/extension-store.js";
import { PUBLISHED_TYPES } from "../../src/published/events.js";
import { readLastRun } from "../../src/plugins/store.js";
import { useTemp } from "../runtime/helpers.js";
import {
  deliveries,
  EVERY,
  type Home,
  newHome as homeIn,
  runTask,
} from "./deliver-helpers.js";
import { writePlugin } from "./helpers.js";

const temp = useTemp();
const newHome = () => homeIn(temp);

const ID = "example.views";
const DECLARED = [
  { id: `${ID}/quality`, attach: "task", title: "Quality", components: 0 },
  { id: `${ID}/health`, attach: "factory", title: "Health", components: 0 },
];

/** A plugin without the SDK that declares two views and answers a delivery with `deliver`. */
const plugin = (
  deliver: string,
) => `import { createInterface } from "node:readline";
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
const text = (words) => [{ type: "text", text: words }];
const view = (name, attach, body, more = {}) => ({ id: "${ID}/" + name, attach, title: name, components: 0, body, ...more });
const deliver = (events) => { const [first] = events; const time = first.time; const task = first.task.id; ${deliver} };
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") {
    send({ id, result: { apiVersion: 0 } });
    send({ id: "r", method: "register", params: { events: ${JSON.stringify(PUBLISHED_TYPES)}, jobs: [], views: ${JSON.stringify(DECLARED)} } });
  } else if (method === "events.deliver") send({ id, result: deliver(params.events) });
  else if (method === "shutdown") {
    send({ id, result: null });
    process.stdin.destroy();
  }
});
`;

const PERMISSIONS = ["tasks:delivery", "ui:contribute"];

async function enabled(at: Home, code: string, permissions = PERMISSIONS) {
  const folder = writePlugin(temp("p"), ID, plugin(code), {
    permissions,
    events: EVERY,
  });
  await at.ofs(["plugin", "link", folder]);
  await at.ofs(["plugin", "enable", ID, "--factory", "deliveries"]);
}

const kept = (at: Home, filter: Parameters<typeof readRecords>[1] = {}) =>
  readRecords(at.factory.id, filter, at.env).map(({ record }) => record);

describe("a view answered to a delivery", () => {
  it("is kept once for each task and once for the factory, the newest in place of the last", async () => {
    const at = await newHome();
    await enabled(
      at,
      `return { records: [
        { record: "view", time, task, view: view("quality", "task", text("of " + events.length)) },
        { record: "view", time, view: view("health", "factory", text("after " + first.type)) },
      ] };`,
    );
    const { taskId } = await runTask(at, { batch: 1 });
    const views = kept(at, { record: "view" });
    // One of the task and one of the factory, though every delivery answered with both.
    expect(views).toHaveLength(2);
    expect(kept(at, { task: taskId })).toMatchObject([
      { record: "view", task: taskId, view: { id: `${ID}/quality` } },
    ]);
    expect(kept(at, { task: "" })).toMatchObject([
      {
        record: "view",
        view: { id: `${ID}/health`, body: [{ text: "after task.ended" }] },
      },
    ]);
    expect(kept(at, { record: "observation" })).toEqual([]);
    expect(kept(at, { newest: 1 })).toHaveLength(1);
    // What it declared is on record without `ofs plugin doctor`.
    expect(readLastRun(ID, at.factory.id, at.env)?.registered?.views).toEqual(
      DECLARED,
    );
    const listed = await at.ofs([
      "plugin",
      "records",
      "--factory",
      "deliveries",
    ]);
    expect(listed).toContain(`view ${ID}/health on a factory  health`);
    expect(listed).toContain(`${taskId}  view ${ID}/quality on a task`);
  });

  const refused: [string, string, string[], string][] = [
    [
      "a view it did not declare",
      `return { records: [{ record: "view", time, view: view("other", "factory", []) }] };`,
      PERMISSIONS,
      `records.0.view.id: "${ID}/other" is no view it declared with register`,
    ],
    [
      "a view attached elsewhere than declared",
      `return { records: [{ record: "view", time, view: view("health", "page", []) }] };`,
      PERMISSIONS,
      `records.0.view.attach: it declared ${ID}/health on factory`,
    ],
    [
      "a task's view without its task",
      `return { records: [{ record: "view", time, view: view("quality", "task", []) }] };`,
      PERMISSIONS,
      "records.0.task: a view that attaches to a task names the task it is of",
    ],
    [
      "a factory's view with a task",
      `return { records: [{ record: "view", time, task, view: view("health", "factory", []) }] };`,
      PERMISSIONS,
      "records.0.task: a view that attaches to a factory is of no task",
    ],
    [
      "a view of a task that is not of the delivery",
      `return { records: [{ record: "view", time, task: "t-other", view: view("quality", "task", []) }] };`,
      PERMISSIONS,
      'records.0.task: "t-other" is not the task of an event of this delivery',
    ],
    [
      "a body the schema refuses",
      `return { records: [{ record: "view", time, view: view("health", "factory", [{ type: "text", text: "a", colour: "red" }, { type: "text" }]) }] };`,
      PERMISSIONS,
      "records.0.view.body[0].colour: is no field of the schema (and 1 more)",
    ],
    [
      "a view over a limit",
      `return { records: [{ record: "view", time, view: view("health", "factory", text("x".repeat(2001))) }] };`,
      PERMISSIONS,
      "over the limit of 2000 characters in a text",
    ],
    [
      "a view without the permission to draw",
      `return { records: [{ record: "view", time, view: view("health", "factory", []) }] };`,
      ["tasks:delivery", "storage:own"],
      "declared more than its permissions cover: views need ui:contribute",
    ],
  ];

  it.each(refused)(
    "is refused whole: %s",
    async (_, code, permissions, why) => {
      const at = await newHome();
      await enabled(at, code, permissions);
      await at.ofs(["run", "some work", "--detach"]);
      await at.ofs(["start", "--drain"]);
      const state = (await deliveries(at))[ID];
      expect(state).toMatchObject({ delivered: 0, failures: 1 });
      expect(state?.lastError).toContain(why);
      expect(kept(at)).toEqual([]);
    },
  );
});
