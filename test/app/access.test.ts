// @module-tag protection
/**
 * Who a request comes from (`src/app/server/access.ts`) and the server that other machines reach
 * (`network.ts`): it does not start open, every request passes the one check before any route,
 * and it answers only to the name it was started under. The token is made here at run time.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ACCESS_DIGEST,
  configuredAccess,
  LOCAL_ACCESS,
  tokenAccess,
} from "../../src/app/server/access.js";
import { NetworkRefusedError } from "../../src/app/server/network.js";
import { startAppServer } from "../../src/app/server/server.js";
import { ReadHome } from "../../src/runtime/read.js";
import { SECURITY_HEADERS } from "../../src/ui/server/http.js";
import type { UiServer } from "../../src/ui/server/server.js";
import { http, type Reply } from "../ui/helpers.js";

const token = randomBytes(32).toString("hex");
const digestOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const digest = digestOf(token);
const access = tokenAccess(Buffer.from(digest, "hex"));
const bearer = { Authorization: `Bearer ${token}` };

const root = mkdtempSync(join(tmpdir(), "ofs-app-access-"));
const webRoot = join(root, "page");
const INDEX = "<!doctype html><title>next</title>\n";
let home: ReadHome;

beforeAll(() => {
  mkdirSync(join(webRoot, "assets"), { recursive: true });
  writeFileSync(join(webRoot, "index.html"), INDEX);
  writeFileSync(join(webRoot, "assets", "app-1a.js"), "export {};\n");
  home = new ReadHome({ env: { ...process.env, OFS_HOME: join(root, "h") } });
});

afterAll(() => {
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

describe("the access the environment configures", () => {
  it("is none when the variable is unset, empty or blank", () => {
    for (const value of [undefined, "", "   ", "\n"])
      expect(configuredAccess({ [ACCESS_DIGEST]: value })).toBeUndefined();
  });

  it("refuses a value that is not a digest, without repeating it", () => {
    for (const value of [token.slice(0, 40), `${digest}0`, "not a digest"]) {
      const refusal = (() => {
        try {
          configuredAccess({ [ACCESS_DIGEST]: value });
          return "";
        } catch (error) {
          return String(error);
        }
      })();
      expect(refusal).toContain(`${ACCESS_DIGEST} must be the SHA-256`);
      expect(refusal).not.toContain(value);
    }
    expect(() => configuredAccess({ [ACCESS_DIGEST]: digestOf("") })).toThrow(
      "empty token",
    );
  });

  it("knows the holder of the token from the digest alone, in either case of its letters", () => {
    for (const value of [digest, digest.toUpperCase(), ` ${digest}\n`]) {
      const configured = configuredAccess({ [ACCESS_DIGEST]: value });
      expect(
        configured?.identify({ authorization: `Bearer ${token}` }),
      ).toEqual({ name: "access-token" });
      expect(
        configured?.identify({ authorization: `Bearer ${token}x` }),
      ).toBeUndefined();
    }
  });
});

describe("a server that other machines reach", () => {
  it("does not start open, or on every address at once", async () => {
    const port = 0;
    for (const [host, given] of [
      ["192.0.2.10", undefined],
      ["192.0.2.10", LOCAL_ACCESS],
      ["ofs.example", undefined],
      ["0.0.0.0", access],
      ["::", access],
      ["[::]", access],
      // Another spelling of every address: found out once it is listened on, and closed again.
      ["0:0:0:0:0:0:0:0", access],
    ] as const) {
      const started = startAppServer({
        home,
        port,
        webRoot,
        host,
        ...(given && { access: given }),
      });
      await expect(started, host).rejects.toBeInstanceOf(NetworkRefusedError);
      await expect(started, host).rejects.toThrow(`--host ${host}: `);
    }
  });
});

describe("a server with an access token", () => {
  let server: UiServer;
  beforeAll(async () => {
    // Started under a name, as a hosted one is; the name is this machine's own, so the test needs no network.
    server = await startAppServer({
      home,
      port: 0,
      webRoot,
      host: "127.0.0.1",
      access,
    });
  });
  afterAll(() => server?.close());

  const PATHS = [
    "/",
    "/web-1a2b/tasks",
    "/assets/app-1a.js",
    "/favicon.ico",
    "/theme.css",
    "/api/overview",
    "/api/themes",
    "/api/live",
    "/api/task/t-none/document/x",
    "/api/nothing",
    "/no.such",
  ];

  it("answers no request without the token: 401, the policy's headers, and nothing of the factory", async () => {
    const without: Array<Record<string, string>> = [
      {},
      { Authorization: "Bearer" },
      { Authorization: `Bearer ${token.slice(0, -1)}` },
      { Authorization: `Bearer ${token}0` },
      { Authorization: `Bearer ${digest}` },
      {
        Authorization: `Basic ${Buffer.from(`ofs:${token}`).toString("base64")}`,
      },
      { Authorization: `Token ${token}` },
      { Cookie: `token=${token}` },
      { "X-Access-Token": token },
    ];
    for (const path of PATHS) {
      for (const headers of without) {
        const reply = await http(server.port, path, { headers });
        const what = `${path} ${Object.keys(headers).join()}`;
        expect(reply.status, what).toBe(401);
        expect(reply.headers["www-authenticate"]).toBe('Bearer realm="ofs"');
        expect(JSON.parse(reply.body)).toEqual({
          error:
            "unauthorized: send this server's access token as Authorization: Bearer <token>",
        });
        expectHeaders(reply, what);
      }
    }
    // The token is not read from an address: it would stay in histories and logs.
    const inAddress = await http(server.port, `/api/overview?token=${token}`);
    expect(inAddress.status).toBe(401);
  });

  it("refuses before it says which methods exist", async () => {
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      const reply = await http(server.port, "/api/overview", { method });
      expect(reply.status, method).toBe(401);
      expect(reply.headers["allow"]).toBeUndefined();
    }
    const known = await http(server.port, "/api/overview", {
      method: "POST",
      headers: bearer,
    });
    expect([known.status, known.headers["allow"]]).toEqual([405, "GET"]);
  });
});

describe("a server with an access token, given the token", () => {
  let server: UiServer;
  beforeAll(async () => {
    server = await startAppServer({
      home,
      port: 0,
      webRoot,
      host: "127.0.0.1",
      access,
    });
  });
  afterAll(() => server?.close());

  it("answers with the token as it does on loopback", async () => {
    const page = await http(server.port, "/", { headers: bearer });
    expect([page.status, page.body]).toEqual([200, INDEX]);
    expectHeaders(page, "/");
    const overview = await http(server.port, "/api/overview", {
      headers: bearer,
    });
    expect(overview.status).toBe(200);
    expect(JSON.parse(overview.body)).toHaveProperty("factories");
    expectHeaders(overview, "/api/overview");
    expect(
      (await http(server.port, "/assets/app-1a.js", { headers: bearer }))
        .status,
    ).toBe(200);
    expect(
      (await http(server.port, "/api/nothing", { headers: bearer })).status,
    ).toBe(404);
  });

  it("opens the event stream only with the token", async () => {
    const first = await new Promise<string>((resolveFirst, reject) => {
      const req = get(
        {
          host: "127.0.0.1",
          port: server.port,
          path: "/api/live",
          headers: bearer,
        },
        (res) => {
          expect(res.statusCode).toBe(200);
          expect(res.headers["content-type"]).toContain("text/event-stream");
          res.setEncoding("utf8");
          res.once("data", (chunk: string) => {
            req.destroy();
            resolveFirst(chunk);
          });
        },
      );
      req.on("error", reject);
    });
    expect(first).toContain("event: hello");
  });

  it("answers only to the name it was started under, token or not", async () => {
    for (const host of [
      `localhost:${server.port}`,
      `[::1]:${server.port}`,
      `evil.example:${server.port}`,
      `127.0.0.1:${server.port + 1}`,
      "127.0.0.1",
      "",
    ]) {
      const reply = await http(server.port, "/api/overview", {
        host,
        headers: bearer,
      });
      expect(reply.status, host).toBe(403);
      expect(reply.body).toContain("only to the name it was started under");
      expectHeaders(reply, host);
    }
  });

  it("gives nothing to a request that no route ever sees", async () => {
    // A `Host` that is no host name: the adapter answers it before any middleware runs.
    const raw = await new Promise<string>((resolveRaw, reject) => {
      const socket = connect(server.port, "127.0.0.1", () => {
        socket.write(
          `GET /api/overview HTTP/1.1\r\nHost: a b\r\nAuthorization: Bearer ${token}\r\nConnection: close\r\n\r\n`,
        );
      });
      let text = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk: string) => {
        text += chunk;
      });
      socket.on("end", () => resolveRaw(text));
      socket.on("error", reject);
    });
    expect(raw).toMatch(/^HTTP\/1\.1 40[03] /);
    expect(raw).not.toContain("factories");
  });

  it("is not listening on any other address", () => {
    expect(server.addresses().map((a) => a.address)).toEqual(["127.0.0.1"]);
    expect(server.url).toBe(`http://127.0.0.1:${server.port}/`);
  });
});

describe("a loopback server", () => {
  it("answers the person at this machine without a question, as before", async () => {
    const server = await startAppServer({ home, port: 0, webRoot });
    try {
      const reply = await http(server.port, "/api/overview");
      expect(reply.status).toBe(200);
      expect(reply.headers["www-authenticate"]).toBeUndefined();
    } finally {
      await server.close();
    }
  });
});
