/**
 * A text of an event as `text/plain; charset=utf-8` (never HTML), whole in the log or a blob of the
 * factory, one page of bytes at a time (`?offset=&limit=`, cut on UTF-8 character boundaries).
 * `X-Total-Size` gives the size, `X-Next-Offset` the next page's offset when there is one. The
 * route is `GET /api/task/<id>/text/<event>` (`task.ts`).
 */
import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import type { ServerResponse } from "node:http";
import { HttpError, intParam, sendText } from "../http.js";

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

/** Sends a page of the blob `sha` of the folder `dir`; 404 when the file is not there. */
export function sendBlob(
  res: ServerResponse,
  dir: string,
  sha: string,
  url: URL,
): void {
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
