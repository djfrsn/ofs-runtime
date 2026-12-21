/**
 * Binary evidence files in the factory's blob area (`factories/<id>/blobs/<sha256>`), next to the
 * text blobs of the event log. Content-addressed: a file is written once.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { extname, join } from "node:path";
import { sha256 } from "./hash.js";

/** Files over this size are hashed but not stored. */
const MAX_STORED_BYTES = 50 * 1024 * 1024;

const MEDIA_TYPES = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".svg", "image/svg+xml"],
  [".mp4", "video/mp4"],
  [".webm", "video/webm"],
  [".mov", "video/quicktime"],
  [".txt", "text/plain"],
  [".json", "application/json"],
  [".html", "text/html"],
]);

/** Media type from a file name's extension (a fixed list); `application/octet-stream` otherwise. */
export function mediaType(path: string): string {
  return (
    MEDIA_TYPES.get(extname(path).toLowerCase()) ?? "application/octet-stream"
  );
}

/** A file's digest and size, and its blob reference (null when it was too large to store). */
interface StoredFile {
  sha256: string;
  size: number;
  blob: string | null;
}

/** Hashes a file and stores it as a blob when it is at most `MAX_STORED_BYTES`. */
export function storeFile(factoryDir: string, file: string): StoredFile {
  const size = statSync(file).size;
  const bytes = readFileSync(file);
  const digest = sha256(bytes);
  if (size > MAX_STORED_BYTES) return { sha256: digest, size, blob: null };
  const dir = join(factoryDir, "blobs");
  mkdirSync(dir, { recursive: true });
  const target = join(dir, digest);
  if (!existsSync(target)) {
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, bytes);
    renameSync(tmp, target);
  }
  return { sha256: digest, size, blob: `blobs/${digest}` };
}

/** Reads a blob by its reference (`blobs/<sha256>`), or undefined when it is missing or the reference is not one. */
export function readBlob(
  factoryDir: string,
  ref: string | null | undefined,
): Buffer | undefined {
  if (ref === null || ref === undefined || !/^blobs\/[0-9a-f]{64}$/.test(ref))
    return undefined;
  try {
    return readFileSync(join(factoryDir, ref));
  } catch {
    return undefined;
  }
}
