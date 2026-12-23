/**
 * Shared setup of the control room's tests: a fixture home in a temp folder, a server over it on
 * a free loopback port, and small HTTP helpers that send any method and any Host header.
 */
import { rmSync } from "node:fs";
import { request } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { copyFixture } from "./fixture-template.js";
import {
  FIXTURE_NOW,
  type FixtureManifest,
} from "../../src/ui/fixture/make-fixture-home.js";
import { ReadHome } from "../../src/runtime/read.js";
import { startAppServer } from "../../src/app/server/server.js";
import {
  startUiServer as startClassicServer,
  type UiServer,
} from "../../src/ui/server/server.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import { isJsonObject } from "../../src/ui/server/json.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/**
 * A stand-in for the built page (`index.html`, `app.css`, `favicon.svg`), so `npm test` needs no
 * build: these tests are of the server, which serves whatever page folder it is given.
 */
export const PAGE_ROOT = join(ROOT, "test/ui/page");

/** Whether the server under test is the one of `ofs ui --next`. */
export const NEXT_SERVER = process.env["OFS_TEST_UI_SERVER"] === "next";

/**
 * Starts the server under test. `vitest.config.ts` runs these files twice: against the server of
 * `ofs ui` and, in the project `next-server`, against the one of `ofs ui --next`.
 */
export const startUiServer = NEXT_SERVER ? startAppServer : startClassicServer;

export interface Fixture {
  dir: string;
  manifest: FixtureManifest;
  env: NodeJS.ProcessEnv;
  cleanup(): void;
}

/**
 * How long a hook that builds a whole fixture home may take. Building it runs several factories
 * task by task, and a dozen test files build their own at the same time, so the limit is a
 * hang-detector and not a measure of speed — the same reason `hookTimeout` in `vitest.config.ts`
 * gives a slow runner 180 s. A loaded machine (another runtime process beside the suite) takes
 * longer than 60 s for this one hook while every assertion still passes.
 */
export const FIXTURE_HOOK_MS = 180_000;

export async function makeFixture(
  options: { large?: boolean } = {},
): Promise<Fixture> {
  const { dir, manifest } = await copyFixture(options);
  return {
    dir,
    manifest,
    env: { ...process.env, OFS_HOME: manifest.home },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export interface Running {
  server: UiServer;
  home: ReadHome;
  base: string;
  close(): Promise<void>;
}

/** A server over the fixture's home on a free port, with the fixture's clock (UTC for "today"). */
export async function serve(
  fixture: Fixture,
  options: { now?: () => number; pollMs?: number } = {},
): Promise<Running> {
  const now = options.now ?? (() => FIXTURE_NOW);
  const home = new ReadHome({ env: fixture.env, now });
  const server = await startUiServer({
    home,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
    offsetMinutes: () => 0,
    pollMs: options.pollMs ?? 100,
  });
  return {
    server,
    home,
    base: `http://127.0.0.1:${server.port}`,
    close: async () => {
      await server.close();
      home.close();
    },
  };
}

export interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** One HTTP request with full control of the method and the Host header. */
export function http(
  port: number,
  path: string,
  options: {
    method?: string;
    host?: string;
    headers?: Record<string, string>;
    address?: string;
  } = {},
): Promise<Reply> {
  return new Promise((resolveReply, reject) => {
    const req = request(
      {
        host: options.address ?? "127.0.0.1",
        port,
        path,
        method: options.method ?? "GET",
        setHost: false,
        headers: {
          Host: options.host ?? `127.0.0.1:${port}`,
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolveReply({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** The id the fixture recorded under `role`; a test that names a role the fixture lacks fails here. */
export function idOf(ids: Record<string, string>, role: string): string {
  const id = ids[role];
  if (id === undefined) throw new Error(`the fixture has no ${role}`);
  return id;
}

/** The item at `index` of a list the test knows is long enough: it fails here when it is not. */
export function itemAt<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined)
    throw new Error(`no item at ${index} of ${list.length}`);
  return item;
}

/** `value` when it is a JSON object; a test whose file holds something else fails here. */
export function objectOf(value: Json | undefined, what: string): JsonObject {
  if (value === undefined || !isJsonObject(value))
    throw new Error(`${what} is not an object`);
  return value;
}

export async function json<T>(port: number, path: string): Promise<T> {
  const reply = await http(port, path);
  if (reply.status !== 200)
    throw new Error(`${path}: ${reply.status} ${reply.body}`);
  return JSON.parse(reply.body) as T;
}
