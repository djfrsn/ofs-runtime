/** A factory whose queue has a draft that an agent wrote, and a control room over it. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import {
  QUEUE_ACT_PATH,
  QueueActed,
  type QueueTarget,
} from "../../src/app/act-queue.js";
import type { AppServerOptions } from "../../src/app/server/server.js";
import type { QueueView } from "../../src/queue/view.js";
import { updateConfig } from "../../src/registry/config.js";
import { cli } from "../runtime/helpers.js";
import { planned } from "../ui/plans-home.js";
import { AGENT, PERSON, room } from "./act-helpers.js";

export const SESSION = { ...AGENT, CLAUDE_CODE_SESSION_ID: "s1" };

/** The fields of an act beside its factory and version; a test may send one that no act has. */
type ActFields = Record<
  string,
  | string
  | number
  | boolean
  | null
  | readonly string[]
  | QueueTarget
  | { readonly lane: string }
  | { readonly task: string }
>;

/** Two lanes and a draft of three tasks, in the empty folder `dir`. */
export async function draftedIn(
  dir: string,
  options: Partial<AppServerOptions> & {
    /** What the control room is started in: a person's shell. */
    readonly started?: NodeJS.ProcessEnv;
  } = {},
) {
  const { started = PERSON, ...server } = options;
  const made = await planned(dir);
  const home = join(dir, "home");
  const run = async (env: NodeJS.ProcessEnv, ...args: string[]) => {
    const { code, out, err } = await cli(
      ["queue", ...args, "--factory", made.factory.id, "--json"],
      { home, cwd: dir, env },
    );
    expect(code, err).toBe(0);
    return JSON.parse(out);
  };
  const person = (...args: string[]) => run({ OFS_ACTOR: "sam" }, ...args);
  const agent = async (...args: string[]) => {
    const { version } = await person("list");
    return run(SESSION, ...args, "--from", String(version));
  };
  writeFileSync(join(dir, "page.html"), "<title>Page</title><p>Fast</p>");
  await person("lane", "add", "Main");
  await person("lane", "add", "Side");
  for (const key of ["X-1", "X-2"])
    await person("add", key, "--title", key, "--lane", "Main");
  await agent("draft", "new", "Search");
  const add = (key: string, ...more: string[]) =>
    agent("draft", "add", "Search", key, "--title", `Task ${key}`, ...more);
  await add("X-a", "--request", "First", "--attach", "page.html");
  await add("X-b", "--after", "X-a", "--after", "X-2");
  await add("X-c");
  const r = await room(home, started, { pollMs: 500, ...server });
  const base = `/api/factory/${made.factory.id}/queue`;
  const get = async (path = "") => {
    const sent = await r.get(`${base}${path}`);
    expect(sent.status, sent.body).toBe(200);
    return JSON.parse(sent.body);
  };
  const read = (): Promise<QueueView> => get();
  const send = async (act: string, body: ActFields, from?: number) =>
    r.act(`${QUEUE_ACT_PATH}/${act}`, {
      factory: made.factory.id,
      from: from ?? (await read()).version,
      ...body,
    });
  const acted = async (act: string, body: ActFields) => {
    const sent = await send(act, body);
    expect(sent.status, sent.body).toBe(200);
    return QueueActed.parse(JSON.parse(sent.body));
  };
  const [draft] = (await read()).drafts;
  return {
    r,
    /** Starts the task a key is planned for, and gives its id. */
    start: (key: string) => made.task(key),
    /** Lets the machine run so many tasks at once. */
    allow: (count: number) =>
      updateConfig({ OFS_HOME: home }, (config) => {
        config.limits.parallelRuns = count;
      }),
    lands: made.lands,
    factory: made.factory.id,
    base,
    get,
    read,
    send,
    acted,
    person,
    agent,
    id: draft?.id ?? "",
  };
}
