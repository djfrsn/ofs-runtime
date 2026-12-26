// @module-tag protection
/**
 * The file route over the fixture home: the files a factory is defined by, the text of one, and
 * every refusal. A request names a file of the listing and nothing else: no path it composes
 * reaches the disk (docs/ui.md, "Security model").
 */
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  FactoryFileResponse,
  FactoryFilesResponse,
} from "../../src/ui/server/api/files-types.js";
import { MAX_BYTES } from "../../src/ui/server/api/files.js";
import {
  FIXTURE_HOOK_MS,
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;
let id: string;
/** The folder of the factory the tests read. */
let folder: string;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
  id = fixture.manifest.factories.storefront.id;
  const entry = ui.home.registered().find((f) => f.id === id);
  if (!entry) throw new Error("the fixture has no storefront");
  folder = entry.path;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const files = () =>
  json<FactoryFilesResponse>(port, `/api/factory/${id}/files`);
const names = async () => (await files()).files.map((file) => file.name);
const fileAt = (name: string) =>
  `/api/factory/${id}/file?name=${encodeURIComponent(name)}`;
const ask = (name: string) => http(port, fileAt(name));

/** Runs `body` with `name` of the factory's folder holding `content`, then puts back what was there. */
async function withFile(
  name: string,
  content: string | Buffer,
  body: () => Promise<void>,
): Promise<void> {
  const file = join(folder, ...name.split("/"));
  let before: Buffer | undefined;
  try {
    before = readFileSync(file);
  } catch {
    before = undefined;
  }
  writeFileSync(file, content);
  try {
    await body();
  } finally {
    if (before === undefined) rmSync(file, { force: true });
    else writeFileSync(file, before);
  }
}

describe("GET /api/factory/<id>/files", () => {
  it("lists the files the factory is defined by, by their names in its folder, the factory file first", async () => {
    const answer = await files();
    expect(answer.factory).toEqual({ id, name: "storefront" });
    expect(answer.maxBytes).toBe(MAX_BYTES);
    expect(answer.problem).toBeUndefined();
    expect(answer.files[0]).toMatchObject({
      name: "factory.yaml",
      kind: "factory",
    });
    const workers = answer.files.filter((file) => file.kind === "worker");
    expect(workers.length).toBeGreaterThan(0);
    for (const file of answer.files) {
      expect(file.name).toMatch(/^[^/\\][^\\]*$/);
      expect(file.name).not.toContain("..");
      expect(file.bytes).toBe(
        readFileSync(join(folder, ...file.name.split("/"))).length,
      );
    }
    for (const file of workers)
      expect(file.name).toMatch(/^workers\/[^/]+\/worker\.md$/);
  });

  it("lists the rules file a review stage names", async () => {
    const named =
      "blueprint:\n  worker: foreman\n  stages:\n    check: { x-ofs: { review: { rules: rules.md } } }\n";
    await withFile("rules.md", "---\nsendsBack: []\n---\n", () =>
      withFile("factory.yaml", named, async () => {
        expect((await files()).files).toContainEqual(
          expect.objectContaining({ name: "rules.md", kind: "stage" }),
        );
      }),
    );
  });

  it("lists a prompt file the blueprint names, and no other file of the folder", async () => {
    mkdirSync(join(folder, "notes"), { recursive: true });
    try {
      await withFile(
        "notes/private.md",
        "not a part of the factory\n",
        async () => {
          expect(await names()).not.toContain("notes/private.md");
          expect((await ask("notes/private.md")).status).toBe(404);
        },
      );
    } finally {
      rmSync(join(folder, "notes"), { recursive: true, force: true });
    }
    const listed = await files();
    const yaml = readFileSync(join(folder, "factory.yaml"), "utf8");
    const prompts = listed.files.filter((file) => file.kind === "stage");
    for (const file of prompts) expect(yaml).toContain(file.name);
  });

  it("is a 404 for a factory that is not registered", async () => {
    expect((await http(port, "/api/factory/f-none/files")).status).toBe(404);
    expect(
      (await http(port, "/api/factory/f-none/file?name=factory.yaml")).status,
    ).toBe(404);
  });
});

describe("GET /api/factory/<id>/file", () => {
  it("gives the text of a listed file, with its lines, and no folder of this machine", async () => {
    const reply = await ask("factory.yaml");
    expect(reply.status).toBe(200);
    expect(reply.headers["content-type"]).toContain("application/json");
    const answer: FactoryFileResponse = JSON.parse(reply.body);
    const onDisk = readFileSync(join(folder, "factory.yaml"), "utf8");
    expect(answer.name).toBe("factory.yaml");
    expect(answer.kind).toBe("factory");
    expect(answer.text).toBe(onDisk.replace(/\r\n?/g, "\n"));
    expect(answer.lines).toBe(answer.text.trimEnd().split("\n").length);
    expect(reply.body).not.toContain(fixture.dir);
  });

  it("gives every listed file", async () => {
    for (const name of await names())
      expect((await ask(name)).status, name).toBe(200);
  });

  it("refuses every name that is not in the listing with the same 404", async () => {
    // A file that is there, beside the factory's folder, which each of these would reach.
    writeFileSync(join(folder, "..", "outside.md"), "outside the factory\n");
    const refused = [
      "../outside.md",
      "workers/../../outside.md",
      "workers/../factory.yaml",
      "./factory.yaml",
      "factory.yaml/",
      "/factory.yaml",
      "FACTORY.YAML",
      "factory.yaml\u0000",
      "..\\outside.md",
      join(folder, "factory.yaml"),
      `file://${join(folder, "factory.yaml")}`,
      "workers",
      "",
    ];
    for (const name of refused) {
      const reply = await ask(name);
      expect(reply.status, JSON.stringify(name)).toBe(404);
      expect(JSON.parse(reply.body)).toEqual({ error: "no such file" });
      expect(reply.body).not.toContain("outside the factory");
    }
    // Encoded once more, and with no name at all.
    for (const path of [
      `/api/factory/${id}/file?name=..%252Foutside.md`,
      `/api/factory/${id}/file`,
      `/api/factory/${id}/file/factory.yaml`,
      `/api/factory/${id}/files/factory.yaml`,
    ])
      expect((await http(port, path)).status, path).toBe(404);
  });

  it("neither lists nor reads a file that is a symlink out of the folder", async () => {
    const worker = (await names()).find((name) => name.startsWith("workers/"));
    if (worker === undefined) throw new Error("the fixture has no worker");
    const file = join(folder, ...worker.split("/"));
    const aside = `${file}.aside`;
    const secret = join(fixture.dir, "secret.md");
    writeFileSync(secret, "a secret outside the factory\n");
    renameSync(file, aside);
    try {
      symlinkSync(secret, file);
      expect(await names()).not.toContain(worker);
      const reply = await ask(worker);
      expect(reply.status).toBe(404);
      expect(reply.body).not.toContain("a secret");
    } finally {
      rmSync(file, { force: true });
      renameSync(aside, file);
    }
    expect((await ask(worker)).status).toBe(200);
  });

  it("refuses a file over the limit with a 413 that says so, and sends one at the limit", async () => {
    await withFile("factory.yaml", "a".repeat(MAX_BYTES + 1), async () => {
      const reply = await ask("factory.yaml");
      expect(reply.status).toBe(413);
      expect(JSON.parse(reply.body)).toEqual({
        error: `the file is too large to show: over ${MAX_BYTES} bytes`,
      });
    });
    await withFile("factory.yaml", "a".repeat(MAX_BYTES), async () => {
      const answer = await json<FactoryFileResponse>(
        port,
        fileAt("factory.yaml"),
      );
      expect(answer.bytes).toBe(MAX_BYTES);
    });
  });

  it("refuses a file that is not text with a 415", async () => {
    for (const bytes of [
      Buffer.from([0x66, 0x00, 0x6f]),
      Buffer.from([0xff, 0xfe, 0xfd]),
    ])
      await withFile("factory.yaml", bytes, async () => {
        const reply = await ask("factory.yaml");
        expect(reply.status).toBe(415);
        expect(JSON.parse(reply.body)).toEqual({
          error: "the file is not text",
        });
      });
  });

  it("answers only GET", async () => {
    for (const method of ["POST", "PUT", "DELETE"])
      expect(
        (await http(port, fileAt("factory.yaml"), { method })).status,
      ).toBe(405);
  });
});
