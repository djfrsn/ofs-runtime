/** Plugins for the tests: small ones written on the spot, and tarballs of them. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Json } from "../../src/model/types.js";
import { cli, writeFactory } from "../runtime/helpers.js";

/** Writes files, by path, under `dir`. */
export function writeFiles(dir: string, files: Record<string, string>): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

/** Fields that replace those of a manifest; `undefined` takes one out. */
export type Fields = Record<string, Json | undefined>;

export const manifestOf = (id: string, fields: Fields = {}) =>
  JSON.stringify({
    id,
    name: "A test plugin",
    version: "1.2.3",
    apiVersion: 0,
    entrypoint: "./index.mjs",
    permissions: [],
    ...fields,
  });

/** A package whose entry point is `code`. `fields` replace those of the manifest. */
export function writePlugin(
  dir: string,
  id: string,
  code: string,
  fields: Fields = {},
): string {
  return writeFiles(dir, {
    "ofs-plugin.json": manifestOf(id, fields),
    "index.mjs": code,
  });
}

/**
 * A plugin written without the SDK, which speaks the protocol itself. `registers` is what it
 * declares; `extra` runs in it before anything else.
 */
export function rawPlugin(registers: unknown, extra = ""): string {
  return `import { createInterface } from "node:readline";
import { writeFileSync } from "node:fs";
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
${extra}
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") {
    send({ id, result: { apiVersion: params.apiVersion } });
    send({ id: "r", method: "register", params: ${JSON.stringify(registers)} });
  } else if (method === "shutdown") {
    send({ id, result: null });
    process.stdin.destroy();
  }
});
`;
}

export const NOTHING = { events: [], jobs: [], views: [] };

/** One entry of a tarball: a file unless `type` says otherwise. */
interface TarEntry {
  readonly name: string;
  readonly text?: string;
  readonly type?: string;
}

function tarHeader(name: string, size: number, type: string): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write("0000644\0", 100);
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  header.fill(" ", 148, 156);
  header.write(type, 156);
  header.write("ustar\0", 257);
  const sum = header.reduce((all, byte) => all + byte, 0);
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return header;
}

export function tarball(entries: readonly TarEntry[]): Buffer {
  const blocks = entries.flatMap(({ name, text = "", type = "0" }) => {
    const body = Buffer.from(text);
    const padding = Buffer.alloc((512 - (body.length % 512)) % 512);
    return [tarHeader(name, body.length, type), body, padding];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

/** Registers a small factory in `home` and returns its folder. */
export async function registerFactory(
  home: string,
  dir: string,
  name: string,
): Promise<string> {
  const factory = writeFactory(dir, { name, repositories: [] });
  const registered = await cli(["register", factory], { home });
  if (registered.code !== 0) throw new Error(registered.err);
  return factory;
}
