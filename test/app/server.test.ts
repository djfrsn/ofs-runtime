/**
 * What the server of `ofs ui --next` adds to the one of `ofs ui`. Everything they share is tested
 * by `test/ui/`, which runs against both; here are the page's own addresses, the fonts, a request
 * Hono never sees, and that one module of the server knows the stores.
 */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startAppServer } from "../../src/app/server/server.js";
import { ReadHome } from "../../src/runtime/read.js";
import { SECURITY_HEADERS } from "../../src/ui/server/http.js";
import type { UiServer } from "../../src/ui/server/server.js";
import { http, type Reply } from "../ui/helpers.js";

const SERVER = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/app/server",
);
const INDEX = "<!doctype html><title>next</title>\n";

const root = mkdtempSync(join(tmpdir(), "ofs-app-server-"));
let home: ReadHome;
let server: UiServer;

beforeAll(async () => {
  const webRoot = join(root, "page");
  mkdirSync(join(webRoot, "assets"), { recursive: true });
  writeFileSync(join(webRoot, "index.html"), INDEX);
  writeFileSync(join(webRoot, "assets", "file-1a.woff2"), "font");
  home = new ReadHome({ env: { ...process.env, OFS_HOME: join(root, "h") } });
  server = await startAppServer({ home, port: 0, webRoot });
});

afterAll(async () => {
  await server?.close();
  home?.close();
  rmSync(root, { recursive: true, force: true });
});

/** Every header of the policy with its exact value, and no CORS header. */
function expectHeaders(reply: Reply, what: string): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS))
    expect(reply.headers[name.toLowerCase()], `${what}: ${name}`).toBe(value);
  expect(
    Object.keys(reply.headers).filter((h) => h.startsWith("access-control-")),
  ).toEqual([]);
}

describe("the server of ofs ui --next", () => {
  it("answers an address of the page with the page, and no other unknown path", async () => {
    for (const path of [
      "/",
      "/workbench",
      "/f/web-1a2b/runs",
      "/f/web-1a2b/runs/t-1/x_y",
    ]) {
      const reply = await http(server.port, path);
      expect([reply.status, reply.body], path).toEqual([200, INDEX]);
      expectHeaders(reply, path);
    }
    for (const path of ["/f", "/f/", "/runs", "/f/a/state.db", "/f/%2fa"]) {
      const reply = await http(server.port, path);
      expect(reply.status, path).toBe(404);
      expectHeaders(reply, path);
    }
  });

  it("serves the fonts of its own page", async () => {
    const reply = await http(server.port, "/assets/file-1a.woff2");
    expect(reply.status).toBe(200);
    expect(reply.headers["content-type"]).toBe("font/woff2");
    expectHeaders(reply, "font");
  });

  it("carries every header on a refusal, also of a Host that is no host name", async () => {
    for (const host of ["evil.example", "", "a/b", "a b"]) {
      const reply = await http(server.port, "/api/overview", { host });
      expect(reply.status, host).toBe(403);
      expect(reply.headers["content-type"]).toBe(
        "application/json; charset=utf-8",
      );
      expectHeaders(reply, host);
    }
    for (const method of ["POST", "HEAD", "TRACE"]) {
      const reply = await http(server.port, "/", { method });
      expect(reply.status, method).toBe(405);
      expect(reply.headers["allow"]).toBe("GET");
      expectHeaders(reply, method);
    }
    const unreadable = await http(server.port, "//");
    expect(unreadable.status).toBe(404);
    expectHeaders(unreadable, "//");
  });
});

describe("the stores of a factory", () => {
  it("are known to stores.ts alone", () => {
    const knows = readdirSync(SERVER).filter((name) =>
      /^import (?!type )[^;]*(?:\/context|\/live|\/routes|\/read|\/store|-index|index-cache)\.js"/m.test(
        readFileSync(join(SERVER, name), "utf8"),
      ),
    );
    expect(knows).toEqual(["stores.ts"]);
  });
});
