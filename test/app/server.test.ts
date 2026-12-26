/**
 * What the server of `ofs ui` adds to the reading API, which `test/ui/` tests on the same server:
 * the page's own addresses, the fonts, a request Hono never sees, and that one module of the
 * server knows the stores.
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

describe("the server of ofs ui", () => {
  it("answers an address of the page with the page, and no other unknown path", async () => {
    for (const path of [
      "/",
      "/workbench",
      "/workbench/shell?state=rail",
      "/web-1a2b",
      "/web-1a2b/tasks",
      "/web-1a2b/tasks/",
      "/web-1a2b/tasks/t-1/events/e-1/and/deeper/x_y",
      "/web-1a2b/tasks/t%20x",
      "/web-1a2b/views/example.qa/task-quality",
      "/web-1a2b/inbox/v1.4.0",
    ]) {
      const reply = await http(server.port, path);
      expect([reply.status, reply.body], path).toEqual([200, INDEX]);
      expectHeaders(reply, path);
    }
    for (const path of [
      "/api/nothing",
      "/assets/gone.js",
      "/theme.css/",
      "/a.b/tasks",
      "/web-1a2b/state.db",
      "/web-1a2b/tasks/state.db",
      "/web-1a2b/inbox/v1.4.0/state.db",
      "/a.b/inbox/v1.4.0",
      "/web-1a2b//tasks",
      "/web-1a2b/%2ftasks",
      "/web-1a2b/a%5cb",
      "/web-1a2b/a%00",
      // Dot segments that lead to what reads as an address of the page.
      "/api/task/t-1/document/../../../../etc/passwd",
      "/web-1a2b/%2e%2E/etc/passwd",
      "/web-1a2b\\..\\etc\\passwd",
      "/web-1a2b/./tasks",
    ]) {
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
    // The files of the server itself: its acting folder reads no store (`test/ui/imports.test.ts`).
    const knows = readdirSync(SERVER).filter(
      (name) =>
        name.endsWith(".ts") &&
        /^import (?!type )[^;]*(?:\/context|\/live|\/routes|\/read|\/store|-index|index-cache)\.js"/m.test(
          readFileSync(join(SERVER, name), "utf8"),
        ),
    );
    expect(knows).toEqual(["stores.ts"]);
  });
});
