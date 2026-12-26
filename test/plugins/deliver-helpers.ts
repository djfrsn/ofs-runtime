/** What the tests of deliveries share: a scratch home with a factory, plugins written on the spot, and a task run by `ofs start`. */
import { cpSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { expect } from "vitest";
import { z } from "zod";
import { runCli } from "../../src/cli/program.js";
import type { Json } from "../../src/model/types.js";
import { PLUGIN_LIMITS } from "../../src/plugins/connection.js";
import {
  DELIVERY_RULE,
  type DeliveryRule,
} from "../../src/plugins/extension-store.js";
import { PUBLISHED, PUBLISHED_TYPES } from "../../src/published/events.js";
import { readPublished } from "../../src/published/read.js";
import { readConfig } from "../../src/registry/config.js";
import {
  fakeDrivers,
  makeRepo,
  parseJson,
  personEnv,
  present,
  taskIdFrom,
  writeFactory,
} from "../runtime/helpers.js";
import { writePlugin } from "./helpers.js";

/** `useTemp()` of the test file. */
type Temp = (prefix: string) => string;

const SDK = fileURLToPath(
  new URL("../../src/plugins/sdk/index.ts", import.meta.url),
);

/** A copy of `examples/plugins/<name>`, built as its `build.mjs` does, with this checkout's SDK. */
export async function builtExample(temp: Temp, name: string): Promise<string> {
  const folder = temp(name);
  const example = new URL(`../../examples/plugins/${name}`, import.meta.url);
  cpSync(fileURLToPath(example), folder, { recursive: true });
  await build({
    entryPoints: [join(folder, "src", "index.js")],
    outfile: join(folder, "dist", "index.mjs"),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    alias: { "ofs-runtime/plugin-sdk": SDK },
  });
  return folder;
}

export const EVERY = PUBLISHED_TYPES.map(
  (type): Record<string, Json> =>
    PUBLISHED[type].stability === "experimental"
      ? { type, version: PUBLISHED[type].version, experimental: true }
      : { type, version: PUBLISHED[type].version },
);
export const FIELDS = {
  permissions: ["tasks:delivery", "storage:own"],
  events: EVERY,
};

/**
 * A plugin without the SDK that registers every type and answers a delivery with `deliver`, the
 * body of a function of the delivery's `events` that returns the answer.
 */
export const plugin = (
  deliver: string,
) => `import { createInterface } from "node:readline";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
const deliver = (events) => { ${deliver} };
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") {
    send({ id, result: { apiVersion: 0 } });
    send({ id: "r", method: "register", params: { events: ${JSON.stringify(PUBLISHED_TYPES)}, jobs: [], views: [] } });
  } else if (method === "events.deliver") {
    const result = deliver(params.events);
    if (result !== undefined) send({ id, result });
  } else if (method === "shutdown") {
    send({ id, result: null });
    process.stdin.destroy();
  }
});
`;

/** Appends each delivery to `file` as one line: the ids of its events. */
export const records = (file: string) =>
  `appendFileSync(${JSON.stringify(file)}, JSON.stringify(events.map((e) => e.id)) + "\\n");`;

export interface Home {
  home: string;
  /** The test file's folder maker. */
  temp: Temp;
  repo: string;
  env: NodeJS.ProcessEnv;
  factory: ReturnType<typeof readConfig>["factories"][number];
  /** `ofs` as a person, with short deadlines for plugins. */
  ofs(args: string[], rule?: Partial<DeliveryRule>): Promise<string>;
}

/** `drivers` play the agents; without them every stage of the factory succeeds. */
export async function newHome(
  temp: Temp,
  drivers: Pick<ReturnType<typeof fakeDrivers>, "factory"> = fakeDrivers(),
): Promise<Home> {
  const home = temp("home");
  const folder = writeFactory(temp("factory"), {
    name: "deliveries",
    repositories: [{ owner: "acme-test", name: "queued" }],
  });
  const repo = makeRepo(
    join(temp("repo"), "queued"),
    "git@github.com:acme-test/queued.git",
  );
  const env = personEnv({ OFS_HOME: home });
  const ofs: Home["ofs"] = async (args, rule = {}) => {
    let out = "";
    let err = "";
    const code = await runCli(
      args,
      { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
      {
        env,
        cwd: repo,
        interactive: true,
        runtime: { pollMs: 20, driverFactory: drivers.factory },
        // A person's deadlines: only a test of a plugin that does not answer shortens one.
        pluginLimits: PLUGIN_LIMITS,
        // One try in a runner's life, unless a test asks for more.
        deliveryRule: { ...DELIVERY_RULE, backoffMs: 600_000, ...rule },
      },
    );
    expect(err).toBe("");
    expect(code, out).toBe(0);
    return out;
  };
  await ofs(["register", folder, "--checkout", `acme-test/queued=${repo}`]);
  const factory = present(readConfig(env).factories[0], "the factory");
  return { home, temp, repo, env, factory, ofs };
}

/** Links a plugin written on the spot and enables it. */
export async function withPlugin(
  at: Home,
  id: string,
  code: string,
): Promise<void> {
  await at.ofs(["plugin", "link", writePlugin(at.temp("p"), id, code, FIELDS)]);
  await at.ofs(["plugin", "enable", id, "--factory", "deliveries"]);
}

/** One task from its request to its end: queued, run to its gate, answered, run to completion. */
export async function runTask(at: Home, rule?: Partial<DeliveryRule>) {
  const taskId = taskIdFrom(await at.ofs(["run", "some work", "--detach"]));
  const first = await at.ofs(["start", "--drain"], rule);
  const gate = present(
    /at gate ship \((g-[a-z0-9]+)\)/.exec(first)?.[1],
    "a gate",
  );
  await at.ofs(["answer", gate, "approve", "--no-run"]);
  const second = await at.ofs(["start", "--drain"], rule);
  expect(second).toContain(`deliveries ${taskId} completed`);
  return { taskId, out: first + second };
}

/** The types of the task's own events, in the order of its log. */
export function logOf(at: Home): string[] {
  const db = new DatabaseSync(
    join(at.home, "factories", at.factory.id, "state.db"),
    { readOnly: true },
  );
  try {
    return db
      .prepare("SELECT type FROM events ORDER BY seq")
      .all()
      .map((row) => String(row["type"]));
  } finally {
    db.close();
  }
}

const deliverySchema = z.looseObject({
  delivered: z.number(),
  failures: z.number(),
  pausedAt: z.string().optional(),
  lastError: z.string().optional(),
});
const listSchema = z.array(
  z.looseObject({
    id: z.string(),
    enabledFor: z.array(z.looseObject({ delivery: deliverySchema.optional() })),
  }),
);

/** How deliveries to each plugin stand, by plugin id, as `ofs plugin list --json` gives it. */
export async function deliveries(at: Home) {
  const listed = parseJson(
    listSchema,
    await at.ofs(["plugin", "list", "--json"]),
  );
  return Object.fromEntries(
    listed.map((p) => [p.id, p.enabledFor[0]?.delivery]),
  );
}

export const published = (at: Home) =>
  readPublished(at.factory, {
    limit: 100,
    types: PUBLISHED_TYPES,
    env: at.env,
  });
