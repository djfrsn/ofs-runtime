// @module-tag protection
/**
 * The control room's file serving on a page folder that holds what it should not serve: a folder
 * named like a script, and a link to a file outside the folder. Neither is served. And a closed
 * server listens on no address.
 */
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadHome } from "../../src/runtime/read.js";
import type { UiServer } from "../../src/ui/server/server.js";
import { http, startUiServer } from "./helpers.js";

const root = realpathSync.native(
  mkdtempSync(join(tmpdir(), "ofs-ui-branches-")),
);
const webRoot = join(root, "web");
let home: ReadHome;
let server: UiServer;

beforeAll(async () => {
  mkdirSync(join(webRoot, "folder.js"), { recursive: true });
  writeFileSync(
    join(webRoot, "index.html"),
    "<!doctype html><title>t</title>\n",
  );
  writeFileSync(join(webRoot, "app.js"), "export {};\n");
  writeFileSync(join(root, "secret.js"), "secret\n");
  symlinkSync(join(root, "secret.js"), join(webRoot, "leak.js"));
  home = new ReadHome({
    env: { ...process.env, OFS_HOME: join(root, "home") },
  });
  server = await startUiServer({ home, port: 0, webRoot });
});

afterAll(async () => {
  await server.close();
  home.close();
  rmSync(root, { recursive: true, force: true });
});

describe("the page's own files", () => {
  it("serves a script of the page folder", async () => {
    const r = await http(server.port, "/app.js");
    expect(r.status).toBe(200);
    expect(r.body).toBe("export {};\n");
  });

  it("a folder named like a script is not served", async () => {
    expect((await http(server.port, "/folder.js")).status).toBe(404);
  });

  it("a link in the page folder to a file outside it is not served", async () => {
    const r = await http(server.port, "/leak.js");
    expect(r.status).toBe(404);
    expect(r.body).not.toContain("secret");
  });
});

describe("a closed server", () => {
  it("listens on no address", async () => {
    const other = await startUiServer({ home, port: 0, webRoot });
    expect(other.addresses().length).toBeGreaterThan(0);
    await other.close();
    expect(other.addresses()).toEqual([]);
  });
});
