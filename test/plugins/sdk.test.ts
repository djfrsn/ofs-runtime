/** The SDK's loop, in this process: what it sends for what `activate` declared, and when it ends. */
import { once } from "node:events";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { expect, it } from "vitest";
import type { Json } from "../../src/model/types.js";
import { checkDeclarations } from "../../src/plugins/declarations.js";
import type { PluginDefinition } from "../../src/plugins/sdk/index.js";
import { serve } from "../../src/plugins/sdk/serve.js";

const START = {
  apiVersion: 0,
  factory: { id: "f-1", name: "one-factory" },
  permissions: ["jobs:sync"],
};

/** A plugin that is being served, and the host's end of its pipes. */
function served(definition: PluginDefinition) {
  const input = new PassThrough();
  const output = new PassThrough();
  const errors = new PassThrough();
  const ended = new PassThrough();
  const exit = (code: number) => void ended.emit("code", code);
  serve(definition, { input, output, errors, exit });
  const lines = createInterface({ input: output })[Symbol.asyncIterator]();
  return {
    errors,
    exitCode: once(ended, "code").then(([code]: unknown[]) => code),
    ask: (id: number, method: string, params: unknown) =>
      void input.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
      ),
    tell: (message: unknown) =>
      void input.write(`${JSON.stringify(message)}\n`),
    hangUp: () => void input.end(),
    next: async (): Promise<Json> =>
      JSON.parse(String((await lines.next()).value)),
  };
}

it("turns what activate declares into register, and calls no handler", async () => {
  const called: string[] = [];
  const plugin = served({
    async activate(ctx) {
      await Promise.resolve();
      called.push(
        `activate for ${ctx.factory.name}: ${ctx.permissions.join()}`,
      );
      ctx.events.subscribe("gate.answered", () => void called.push("event"));
      ctx.jobs.register({
        id: "sync",
        interval: "6h",
        run: (checkpoint) => {
          called.push("job");
          return { records: [], checkpoint: [checkpoint, "next"] };
        },
      });
      ctx.views.register({
        id: "example.a/page",
        attach: "page",
        title: "A page",
        components: 0,
      });
    },
  });
  plugin.ask(1, "initialize", START);
  expect(await plugin.next()).toEqual({
    jsonrpc: "2.0",
    id: 1,
    result: { apiVersion: 0 },
  });
  const declared = {
    events: ["gate.answered"],
    jobs: [{ id: "sync", interval: "6h" }],
    views: [
      {
        id: "example.a/page",
        attach: "page",
        title: "A page",
        components: 0,
      },
    ],
  };
  expect(await plugin.next()).toEqual({
    jsonrpc: "2.0",
    id: "register",
    method: "register",
    params: declared,
  });
  expect(
    checkDeclarations(declared, {
      id: "example.a",
      permissions: ["tasks:delivery", "jobs:sync", "ui:contribute"],
      events: [{ type: "gate.answered", version: 1 }],
    }),
  ).toEqual(declared);
  plugin.tell({ jsonrpc: "2.0", id: "register", result: null });
  plugin.ask(2, "events.cancel", {});
  expect(await plugin.next()).toMatchObject({ id: 2, error: { code: -32601 } });
  plugin.ask(3, "shutdown", {});
  expect(await plugin.next()).toEqual({ jsonrpc: "2.0", id: 3, result: null });
  expect(await plugin.exitCode).toBe(0);
  expect(called).toEqual(["activate for one-factory: jobs:sync"]);
});

it("sends the measures it registers, and no such field without one", async () => {
  const measure = {
    id: "example.a/runs",
    label: "Runs",
    about: "How often it ran.",
    unit: "count",
    aggregate: "sum",
    group: "Work",
  } as const;
  const plugin = served({
    activate: (ctx) => ctx.measures.register(measure),
  });
  plugin.ask(1, "initialize", START);
  await plugin.next();
  expect(await plugin.next()).toMatchObject({
    method: "register",
    params: { events: [], jobs: [], views: [], measures: [measure] },
  });
  plugin.tell({ jsonrpc: "2.0", id: "register", result: null });
  plugin.ask(3, "shutdown", {});
  await plugin.next();
  expect(await plugin.exitCode).toBe(0);
});

it("runs a job with the checkpoint it is given, and refuses one it did not register", async () => {
  const plugin = served({
    activate(ctx) {
      ctx.jobs.register({
        id: "sync",
        interval: "6h",
        run: (checkpoint) => ({ records: [], checkpoint: [checkpoint] }),
      });
    },
  });
  plugin.ask(1, "initialize", START);
  await plugin.next();
  await plugin.next();
  plugin.ask(2, "jobs.run", { job: "sync", checkpoint: { page: 2 } });
  expect(await plugin.next()).toEqual({
    jsonrpc: "2.0",
    id: 2,
    result: { records: [], checkpoint: [{ page: 2 }] },
  });
  plugin.ask(3, "jobs.run", { job: "other", checkpoint: null });
  expect(await plugin.next()).toMatchObject({ id: 3, error: { code: -32602 } });
});

const asks = (id: string, params: Json) => ({
  jsonrpc: "2.0",
  id,
  method: "records.read",
  params,
});

it("hands over settings and credentials, and asks for its records one page at a time", async () => {
  const plugin = served({
    activate(ctx) {
      ctx.jobs.register({
        id: "sync",
        interval: "6h",
        run: async () => {
          const pages = await Promise.all([
            ctx.records.read({ kind: "a" }),
            ctx.records.read(),
          ]);
          const { site = null } = ctx.settings;
          const checkpoint = [
            site,
            ctx.credentials["token"] ?? null,
            pages.map(({ next = null }) => next),
          ];
          return { records: [], checkpoint };
        },
      });
    },
  });
  plugin.ask(1, "initialize", {
    ...START,
    settings: { site: "a site" },
    credentials: { token: "a token" },
  });
  await plugin.next();
  await plugin.next();
  plugin.ask(2, "jobs.run", { job: "sync", checkpoint: null });

  expect(await plugin.next()).toEqual(asks("records-1", { kind: "a" }));
  plugin.tell({
    jsonrpc: "2.0",
    id: "records-1",
    result: { records: [], next: "n" },
  });
  // The second was not sent before the first was answered.
  expect(await plugin.next()).toEqual(asks("records-2", {}));
  plugin.tell({ jsonrpc: "2.0", id: "records-2", result: { records: [] } });
  expect(await plugin.next()).toMatchObject({
    id: 2,
    result: { checkpoint: ["a site", "a token", ["n", null]] },
  });
  // Refused: the handler sees it, and here lets it end the plugin.
  plugin.ask(3, "jobs.run", { job: "sync", checkpoint: null });
  await plugin.next();
  const error = { code: -32600, message: "no" };
  plugin.tell({ jsonrpc: "2.0", id: "records-3", error });
  expect(await plugin.exitCode).toBe(1);
  expect(String(plugin.errors.read())).toContain("refused records.read: no");
});

it("refuses a version it does not speak", async () => {
  const plugin = served({ activate: () => undefined });
  plugin.ask(1, "initialize", { ...START, apiVersion: 1 });
  expect(await plugin.next()).toMatchObject({ id: 1, error: { code: -32602 } });
});

it("ends with an error when activate throws or the host refuses register", async () => {
  const throwing = served({
    activate(ctx) {
      ctx.events.subscribe("task.ended", () => undefined);
      ctx.events.subscribe("task.ended", () => undefined);
    },
  });
  throwing.ask(1, "initialize", START);
  expect(await throwing.exitCode).toBe(1);
  expect(String(throwing.errors.read())).toContain(
    "subscribed to task.ended twice",
  );

  const refused = served({ activate: () => undefined });
  refused.ask(1, "initialize", START);
  const error = { code: -32600, message: "no" };
  refused.tell({ jsonrpc: "2.0", id: "register", error });
  expect(await refused.exitCode).toBe(1);
  expect(String(refused.errors.read())).toContain("refused register: no");
});

it("ends when the host is gone", async () => {
  const plugin = served({ activate: () => undefined });
  plugin.hangUp();
  expect(await plugin.exitCode).toBe(0);
});
