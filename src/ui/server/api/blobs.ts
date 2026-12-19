/**
 * `GET /api/blob/<factory-id>/<sha256>?offset=&limit=`: a blob of the factory's blob folder, by
 * its SHA-256 only, as `text/plain; charset=utf-8` (never HTML), one page of bytes at a time
 * (cut on UTF-8 character boundaries). `X-Total-Size` gives the size, `X-Next-Offset` the next
 * page's offset when there is one.
 */
import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import type { ServerResponse } from "node:http";
import type { UiContext } from "../context.js";
import { HttpError, intParam, sendText } from "../http.js";
import type { Route } from "../routes.js";

export const SHA256 = /^[0-9a-f]{64}$/;
const DEFAULT_PAGE = 64 * 1024;
const MAX_PAGE = 1024 * 1024;

const isContinuation = (b: number | undefined) =>
  b !== undefined && (b & 0xc0) === 0x80;

/** A page of bytes, and the offset of the next page when there is one. */
interface BytesPage {
  body: Buffer;
  next?: number;
}

/** One page of `bytes` (a whole text) or of the file, cut on character boundaries. */
function page(
  read: (start: number, length: number) => Buffer,
  size: number,
  offset: number,
  limit: number,
): BytesPage {
  if (offset >= size) return { body: Buffer.alloc(0) };
  // Look 3 bytes either side to move the cut points off the middle of a character.
  const start0 = offset;
  const end0 = Math.min(size, offset + limit);
  const windowStart = start0;
  const windowEnd = Math.min(size, end0 + 3);
  const window = read(windowStart, windowEnd - windowStart);
  let start = 0;
  if (start0 > 0)
    while (start < window.length && start < 3 && isContinuation(window[start]))
      start += 1;
  let end = end0 - windowStart;
  if (end0 < size) while (end > start && isContinuation(window[end])) end -= 1;
  const body = window.subarray(start, end);
  const next = windowStart + end;
  return next < size ? { body, next } : { body };
}

export function sendPage(
  res: ServerResponse,
  read: (start: number, length: number) => Buffer,
  size: number,
  url: URL,
): void {
  const offset = intParam(url, "offset", 0);
  const limit = Math.max(1, intParam(url, "limit", DEFAULT_PAGE, MAX_PAGE));
  const { body, next } = page(read, size, offset, limit);
  const headers = new Map([["X-Total-Size", String(size)]]);
  if (next !== undefined) headers.set("X-Next-Offset", String(next));
  sendText(res, 200, body, Object.fromEntries(headers));
}

/** Reads a blob of a registered factory by SHA-256; 404 when the factory or the file is not there. */
export function sendBlob(
  ctx: UiContext,
  res: ServerResponse,
  factoryId: string,
  sha: string,
  url: URL,
): void {
  if (!SHA256.test(sha))
    throw new HttpError(
      400,
      "a blob is named by its SHA-256 (64 lowercase hex characters)",
    );
  const entry = ctx.home.factories().find((f) => f.id === factoryId);
  if (!entry) throw new HttpError(404, "no such factory");
  const dir = ctx.home.store(entry).blobDir;
  let file: string;
  let size: number;
  try {
    const realDir = realpathSync(dir);
    file = realpathSync(join(dir, sha));
    if (!file.startsWith(realDir + sep)) throw new Error("outside");
    const stat = statSync(file);
    if (!stat.isFile()) throw new Error("not a file");
    size = stat.size;
  } catch {
    throw new HttpError(404, "no such blob");
  }
  const fd = openSync(file, "r");
  try {
    sendPage(
      res,
      (start, length) => {
        const buf = Buffer.alloc(length);
        const n = readSync(fd, buf, 0, length, start);
        return buf.subarray(0, n);
      },
      size,
      url,
    );
  } finally {
    closeSync(fd);
  }
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/blob\/(?<factory>[^/]+)\/(?<sha>[^/]+)$/,
    handle: ({ ctx, params, res, url }) => {
      sendBlob(
        ctx,
        res,
        decodeURIComponent(params["factory"] ?? ""),
        decodeURIComponent(params["sha"] ?? ""),
        url,
      );
      return undefined;
    },
  },
];
