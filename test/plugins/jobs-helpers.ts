/** What the tests of jobs share: a plugin with a job, written on the spot, and a runner's pump with a clock of its own. */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  PLUGIN_LIMITS,
  type PluginLimits,
} from "../../src/plugins/connection.js";
import {
  DELIVERY_RULE,
  type DeliveryRule,
} from "../../src/plugins/extension-store.js";
import { DeliveryPump } from "../../src/plugins/pump.js";
import { parseJson } from "../runtime/helpers.js";
import { newHome, type Home } from "./deliver-helpers.js";
import { writePlugin, type Fields } from "./helpers.js";

export const ID = "example.jobs";
export const SYNC = { id: "sync", interval: "1h" };
export const HOUR = 60 * 60 * 1000;
const PAGE = {
  id: `${ID}/page`,
  attach: "page",
  title: "Page",
  components: 0,
};

/** Bodies of the plugin's functions, and what it asks for. */
interface JobPlugin {
  /**
   * Of `run`: `job` and `checkpoint` are given, and `view(text)` makes a valid record. There as in
   * `deliver`, `told` is what `initialize` said and `read(query)` asks for the plugin's records.
   */
  readonly run: string;
  /** Of `deliver`, which is given `events`. */
  readonly deliver?: string;
  readonly permissions?: string[];
  /** Whether it subscribes to the creation of tasks. */
  readonly events?: boolean;
  /** More fields of its manifest. */
  readonly fields?: Fields;
}

/** An expression of the plugin's code that is true once the test has written the file. */
export const written = (file: string) => `existsSync(${JSON.stringify(file)})`;

/** Code that says it is there by writing the file `starts`, and goes on once `ends` is written. */
export const holds = (starts: string, ends: string) =>
  `writeFileSync(${JSON.stringify(starts)}, String(process.pid)); await once(() => ${written(ends)});`;

/** A plugin without the SDK. It writes a line to `log` when it starts, and around each request. */
const code = (
  log: string,
  { run, deliver = "return {};", events }: JobPlugin,
) => `
import { createInterface } from "node:readline";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
const note = (...words) => appendFileSync(${JSON.stringify(log)}, JSON.stringify(words) + "\\n");
/** Resolves once the condition holds. */
const once = (holds) => new Promise((done) => {
  const look = setInterval(() => { if (holds()) { clearInterval(look); done(); } }, 5);
});
const view = (text) => ({ record: "view", time: "2026-01-01T00:00:00Z", view: { ...${JSON.stringify(PAGE)}, body: [{ type: "text", text }] } });
let told;
const pages = new Map();
const read = (query) => new Promise((done) => {
  const id = "read-" + pages.size;
  pages.set(id, done);
  send({ id, method: "records.read", params: query });
});
const run = async ({ job, checkpoint }) => { ${run} };
const deliver = async ({ events }) => { ${deliver} };
const answer = async (id, what, work) => { const result = await work; note(what, "answers"); send({ id, result }); };
note("starts");
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (method === undefined) pages.get(id)?.(result);
  else if (method === "initialize") {
    told = params;
    send({ id, result: { apiVersion: 0 } });
    send({ id: "r", method: "register", params: { events: ${events ? '["task.created"]' : "[]"}, jobs: [${JSON.stringify(SYNC)}], views: [${JSON.stringify(PAGE)}] } });
  } else if (method === "jobs.run") {
    note("job", params);
    void answer(id, "job", run(params));
  } else if (method === "events.deliver") {
    note("delivery");
    void answer(id, "delivery", deliver(params));
  } else if (method === "shutdown") {
    send({ id, result: null });
    process.stdin.destroy();
  }
});
`;

const askedSchema = z.object({ job: z.string(), checkpoint: z.json() });

/** A home with one factory and the plugin enabled for it, and what the plugin wrote down. */
export async function homeWithJob(
  temp: (prefix: string) => string,
  plugin: JobPlugin,
) {
  const at = await newHome(temp);
  // As a runner leaves it, which has opened the factory's log.
  mkdirSync(join(at.home, "factories", at.factory.id), { recursive: true });
  const log = join(temp("seen"), "log");
  const { permissions = ["jobs:sync", "ui:contribute", "storage:own"] } =
    plugin;
  const fields = plugin.events
    ? {
        permissions: ["tasks:delivery", ...permissions],
        events: [{ type: "task.created", version: 1 }],
      }
    : { permissions };
  await at.ofs([
    "plugin",
    "link",
    writePlugin(temp("p"), ID, code(log, plugin), {
      ...fields,
      ...plugin.fields,
    }),
  ]);
  const enable = () =>
    at.ofs(["plugin", "enable", ID, "--factory", "deliveries"]);
  await enable();
  /** Each line it wrote: its start, a request, or the answer to one. */
  const lines = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => parseJson(z.array(z.json()), line))
      : [];
  return {
    at,
    enable,
    lines,
    words: () =>
      lines().map((line) => line.slice(0, 2).filter(isWord).join(" ")),
    /** The parameters of each `jobs.run`, in order. */
    asked: () =>
      lines()
        .filter(([what, params]) => what === "job" && params !== "answers")
        .map(([, params]) => askedSchema.parse(params)),
  };
}

const isWord = (word: unknown): boolean => z.string().safeParse(word).success;

/** A clock the test moves. It starts now, as a plugin is enabled by the machine's own. */
export class Clock {
  now = Date.now();
  readonly iso = () => new Date(this.now).toISOString();
}

/** Looks until `seen` holds; a loaded machine may take long, and a mistake ends in an error. */
export async function until(
  seen: () => Promise<boolean>,
  what: string,
): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!(await seen())) {
    if (Date.now() > deadline) throw new Error(`never happened: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** What a runner has of plugins, without its loop: a new one knows nothing an earlier one did. */
export function runner(
  at: Home,
  clock: Clock,
  rule: Partial<DeliveryRule> = {},
  limits: Partial<PluginLimits> = {},
) {
  const log: string[] = [];
  let woken: (() => void) | undefined;
  const pump = new DeliveryPump({
    env: at.env,
    log: (line) => log.push(line),
    wake: () => woken?.(),
    now: () => clock.now,
    limits: { ...PLUGIN_LIMITS, ...limits },
    rule: { ...DELIVERY_RULE, ...rule },
  });
  const look = (lastSeq = 0) => pump.look(at.factory, lastSeq);
  /** Waits until no pass runs. */
  const idle = async () => {
    while (pump.busy > 0)
      await new Promise<void>((resolve) => {
        woken = resolve;
      });
  };
  return {
    pump,
    log,
    look,
    idle,
    /** One look of the runner, and the end of what it started. */
    async pass(lastSeq = 0) {
      look(lastSeq);
      await idle();
    },
  };
}
