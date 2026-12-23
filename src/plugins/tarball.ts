/**
 * Unpacks a package's tarball as `npm pack` writes it (gzip, ustar with pax or GNU long names).
 * Read here and not by a program of the machine, so that a link, or a path that leaves the
 * folder, is refused and never written.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { messageOf, PluginError } from "./errors.js";
import { PACKAGE_LIMITS } from "./package-files.js";

const BLOCK = 512;

/** A field of a header: its text up to the first NUL. */
function field(header: Buffer, start: number, length: number): string {
  const bytes = header.subarray(start, start + length);
  const end = bytes.indexOf(0);
  return bytes.toString("utf8", 0, end === -1 ? length : end);
}

function octal(header: Buffer, start: number, length: number): number {
  const text = field(header, start, length).trim();
  return /^[0-7]+$/.test(text) ? Number.parseInt(text, 8) : Number.NaN;
}

/** The sum of the header's bytes, its own checksum field counted as blanks. */
function checksum(header: Buffer): number {
  let sum = 0;
  for (const [at, byte] of header.entries())
    sum += at >= 148 && at < 156 ? 32 : byte;
  return sum;
}

/** The `path` of a pax header: records of the form `<length> <key>=<value>\n`. */
function paxPath(body: Buffer): string | undefined {
  let path: string | undefined;
  for (let at = 0; at < body.length; ) {
    const blank = body.indexOf(32, at);
    const length = Number(body.toString("utf8", at, Math.max(at, blank)));
    if (!Number.isInteger(length) || length <= 0)
      throw new PluginError("the tarball has a damaged header");
    const record = body.toString("utf8", blank + 1, at + length - 1);
    if (record.startsWith("path=")) path = record.slice("path=".length);
    at += length;
  }
  return path;
}

/** A part that is no name, or one Windows would read as a drive, a stream or a folder. */
const unsafe = (part: string) =>
  part === "" || part === "." || part === ".." || /[\\:\0]/.test(part);

/** The path below the tarball's one top folder (`package/` of `npm pack`). */
function pathInside(name: string): string {
  const parts = name.split("/").slice(1);
  if (parts.length === 0 || parts.some(unsafe))
    throw new PluginError(
      `the tarball holds the path ${JSON.stringify(name)}; every file must be inside one top folder, as npm pack writes it`,
    );
  return parts.join("/");
}

interface Entry {
  readonly type: string;
  readonly name: string;
  readonly body: Buffer;
}

function* entriesOf(tar: Buffer): Generator<Entry> {
  for (let at = 0; at + BLOCK <= tar.length; ) {
    const header = tar.subarray(at, at + BLOCK);
    if (header.every((byte) => byte === 0)) return;
    const size = octal(header, 124, 12);
    const body = tar.subarray(at + BLOCK, at + BLOCK + size);
    if (octal(header, 148, 8) !== checksum(header) || body.length !== size)
      throw new PluginError("the tarball is damaged or cut off");
    const prefix =
      field(header, 257, 6) === "ustar" ? field(header, 345, 155) : "";
    const name = field(header, 0, 100);
    yield {
      type: field(header, 156, 1),
      name: prefix === "" ? name : `${prefix}/${name}`,
      body,
    };
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
}

function unzip(file: string): Buffer {
  try {
    return gunzipSync(readFileSync(file), {
      maxOutputLength: PACKAGE_LIMITS.bytes,
    });
  } catch (error) {
    throw new PluginError(
      `cannot read ${file} as a gzip tarball of at most ${PACKAGE_LIMITS.bytes} bytes: ${messageOf(error)}`,
    );
  }
}

export function unpackTarball(file: string, to: string): void {
  let longName: string | undefined;
  let files = 0;
  for (const { type, name, body } of entriesOf(unzip(file))) {
    if (type === "x") longName = paxPath(body) ?? longName;
    else if (type === "L") longName = field(body, 0, body.length);
    else if (type === "" || type === "0") {
      const path = join(to, pathInside(longName ?? name));
      longName = undefined;
      files += 1;
      if (files > PACKAGE_LIMITS.files)
        throw new PluginError(
          `the tarball is over the limit of ${PACKAGE_LIMITS.files} files`,
        );
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, body);
    } else if (type === "5") longName = undefined;
    else if (type !== "g")
      throw new PluginError(
        `the tarball holds ${JSON.stringify(longName ?? name)}, a link or a special file; an installed package holds only files and folders`,
      );
  }
}
