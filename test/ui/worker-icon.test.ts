// @module-tag protection
/**
 * The icon of a worker (`x-ofs.ui.icon`, else its role): what the factory's map gives the page, the
 * warning of `ofs validate`, and the one address that sends a worker's own picture. A picture is a
 * file of the factory's author: only an SVG or a PNG of the worker's own folder is sent, below a
 * limit, as an image under a policy with no script (docs/architecture.md, "Worker icons").
 */
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { MAX_PICTURE_BYTES } from "../../src/resolve/worker-icon.js";
import type { FactoryMapResponse } from "../../src/ui/server/api-types.js";
import { http, json, serve, type Running } from "./helpers.js";

const SAMPLE = resolve(import.meta.dirname, "../../examples/sample-factory");
const dir = mkdtempSync(join(tmpdir(), "ofs-worker-icon-"));
const root = join(dir, "factory");
let ui: Running;
let id: string;

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><script>alert(1)</script><path d="M0 0h16v16H0z"/></svg>';

function put(name: string, content: string | Buffer) {
  const file = join(root, ...name.split("/"));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** A worker on no stage, with these lines in the head of its file. */
const worker = (name: string, head: string) =>
  put(`workers/${name}/worker.md`, `---\n${head}\n---\nYou help.\n`);
const names = (icon: string) =>
  `x-ofs: { ui: { icon: ${JSON.stringify(icon)} } }`;

/** Workers whose file names what cannot be drawn: the worker, the icon, and why not. */
const REFUSED = [
  {
    name: "unknown",
    icon: "rocket",
    why: /no icon has that name; there are foreman, lifecycle/,
  },
  { name: "missing", icon: "./none.svg", why: /no such file/ },
  { name: "large", icon: "./large.svg", why: /over 256 KB/ },
  {
    name: "outside",
    icon: "../with-svg/icon.svg",
    why: /leaves the worker's own folder/,
  },
  {
    name: "absolute",
    icon: "/etc/icon.svg",
    why: /leaves the worker's own folder/,
  },
  { name: "linked", icon: "./linked.svg", why: /symlink/ },
  { name: "other-kind", icon: "./worker.md", why: /an \.svg or a \.png/ },
].filter(({ name }) => name !== "linked" || process.platform !== "win32");

beforeAll(async () => {
  cpSync(SAMPLE, root, { recursive: true });
  worker("carrier", "x-role: lifecycle");
  worker("checker", "x-role: qa");
  worker("early", "workerRole: spec");
  worker("both", "x-role: my-own\nworkerRole: review");
  worker("plain", "description: No role");
  worker("odd", "x-role: gardener");
  worker("guide", `x-role: reviewer\n${names("writer")}`);
  worker("with-svg", names("./icon.svg"));
  put("workers/with-svg/icon.svg", SVG);
  worker("with-png", names("pictures/icon.png"));
  put("workers/with-png/pictures/icon.png", Buffer.from([0x89, 0x50, 0x4e]));
  for (const { name, icon } of REFUSED)
    worker(name, `x-role: reviewer\n${names(icon)}`);
  put("workers/large/large.svg", Buffer.alloc(MAX_PICTURE_BYTES + 1, 0x20));
  if (process.platform !== "win32")
    symlinkSync(
      join(root, "workers/with-svg/icon.svg"),
      join(root, "workers/linked/linked.svg"),
    );
  const env = { ...process.env, OFS_HOME: join(dir, "home") };
  id = (await registerFactory(root, { env })).factory.id;
  ui = await serve({ env });
}, 60_000);

afterAll(async () => {
  await ui?.close();
  rmSync(dir, { recursive: true, force: true });
});

const map = () =>
  json<FactoryMapResponse>(ui.server.port, `/api/factory/${id}`);
const picture = (name: string) =>
  http(
    ui.server.port,
    `/api/factory/${id}/worker-icon?worker=${encodeURIComponent(name)}`,
  );

it("gives each worker the icon its file names, else its role's, else the robot", async () => {
  const icons = Object.fromEntries(
    (await map()).workers.map((one) => [one.id, one.icon]),
  );
  expect(icons).toMatchObject({
    foreman: { name: "foreman", from: "role" },
    carrier: { name: "lifecycle", from: "role" },
    checker: { name: "tester", from: "role" },
    early: { name: "planner", from: "role" },
    both: { name: "reviewer", from: "role" },
    plain: { name: "worker", from: "none" },
    odd: { name: "worker", from: "none" },
    guide: { name: "writer", from: "file" },
    "with-svg": { name: "worker", from: "file", picture: "icon.svg" },
    "with-png": { name: "worker", from: "file", picture: "pictures/icon.png" },
  });
});

it("warns of each icon that cannot be drawn, gives the worker the robot, and sends no file for it", async () => {
  const { workers, diagnostics } = await map();
  const warned = diagnostics.filter((one) => one.code === "x-ofs/unknown-icon");
  expect(warned.map(({ file }) => file).toSorted()).toEqual(
    REFUSED.map(({ name }) => `workers/${name}/worker.md`).toSorted(),
  );
  for (const { name, why } of REFUSED) {
    const icon = workers.find((one) => one.id === name)?.icon;
    expect(icon, name).toMatchObject({ name: "worker", from: "file" });
    expect(icon?.problem, name).toMatch(why);
    expect(icon, name).not.toHaveProperty("picture");
    const found = warned.find(({ file }) => file?.includes(`/${name}/`));
    expect(found?.severity).toBe("warning");
    expect(found?.message).toMatch(why);
    expect((await picture(name)).status, name).toBe(404);
  }
});

it("sends a worker's own picture as an image, under a policy that runs no script", async () => {
  const svg = await picture("with-svg");
  expect(svg.status).toBe(200);
  expect(svg.body).toBe(SVG);
  expect(svg.headers["content-type"]).toBe("image/svg+xml");
  expect(svg.headers["x-content-type-options"]).toBe("nosniff");
  const policy = String(svg.headers["content-security-policy"]);
  expect(policy).toContain("sandbox;");
  expect(policy).toContain("script-src 'none'");
  expect(policy).toContain("default-src 'none'");
  expect((await picture("with-png")).headers["content-type"]).toBe("image/png");
});

it("answers 404 for a worker without a picture, and for a name that is a path", async () => {
  for (const name of [
    "guide",
    "nobody",
    "../with-svg",
    "with-svg/icon.svg",
    "",
  ])
    expect((await picture(name)).status, name).toBe(404);
});
