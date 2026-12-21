/**
 * Writes the output of one `git cat-file --batch` into the files it holds as it arrives, so no
 * file of a factory read from a branch is held whole in memory (D-ref-4). The output is, for each
 * requested blob, a header line `<id> blob <size>`, the blob's bytes, and a line end.
 */
import { chmodSync, closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

/** One file to write: the blob it holds, its git mode, and its path under the folder (`/`). */
export interface BlobFile {
  id: string;
  mode: string;
  path: string;
}

/**
 * Writes all of `bytes` to `fd`: a write may take fewer bytes than it was given, and one that
 * takes none (a full disk that reports no error) stops the copy rather than leave a short file.
 */
export function writeAll(
  fd: number,
  bytes: Uint8Array,
  write: (
    fd: number,
    bytes: Uint8Array,
    offset: number,
    length: number,
  ) => number = writeSync,
): void {
  let at = 0;
  while (at < bytes.length) {
    const wrote = write(fd, bytes, at, bytes.length - at);
    if (wrote <= 0)
      throw new Error("a file of the copy could not be written whole");
    at += wrote;
  }
}

/** The longest header line `cat-file --batch` writes: an id, a type and a size. */
const HEADER_LIMIT = 256;

export class BlobWriter {
  private readonly folder: string;
  private readonly files: readonly BlobFile[];
  private readonly base: string;
  private index = 0;
  private header: Buffer[] = [];
  private headerLength = 0;
  /** Bytes of the current blob still to come; undefined while a header is read. */
  private left: number | undefined;
  /** The line end after a blob is still to come. */
  private lineEnd = false;
  private fd: number | undefined;
  /** Why the output could not be written; the first problem only. */
  problem: Error | undefined;

  constructor(folder: string, files: readonly BlobFile[]) {
    this.folder = folder;
    this.files = files;
    this.base = resolve(folder) + sep;
  }

  /** Takes the next chunk of git's output; false once a problem stopped the writing. */
  push(chunk: Buffer): boolean {
    if (this.problem !== undefined) return false;
    try {
      let at = 0;
      while (at < chunk.length) at = this.step(chunk, at);
    } catch (error) {
      this.problem = error instanceof Error ? error : new Error(String(error));
      this.closeFile();
    }
    return this.problem === undefined;
  }

  /** Closes what is open, and throws when the output did not hold every file whole. */
  finish(): void {
    this.closeFile();
    if (this.problem !== undefined) throw this.problem;
    if (this.index !== this.files.length || this.left !== undefined)
      throw new Error("git's output ended before every file was read");
  }

  /** Reads from `at` on and returns where the next step starts. */
  private step(chunk: Buffer, at: number): number {
    if (this.lineEnd) {
      if (chunk[at] !== 0x0a)
        throw new Error("git's output is not a blob list");
      this.lineEnd = false;
      this.index += 1;
      return at + 1;
    }
    return this.left === undefined
      ? this.readHeader(chunk, at)
      : this.writeBody(chunk, at);
  }

  private readHeader(chunk: Buffer, at: number): number {
    const end = chunk.indexOf(0x0a, at);
    const part = chunk.subarray(at, end < 0 ? chunk.length : end);
    this.header.push(part);
    this.headerLength += part.length;
    if (this.headerLength > HEADER_LIMIT)
      throw new Error("git's output is not a blob list");
    if (end < 0) return chunk.length;
    const line = Buffer.concat(this.header).toString("utf8");
    this.header = [];
    this.headerLength = 0;
    this.open(line);
    return end + 1;
  }

  /** Opens the file of the header `line` (`<id> blob <size>`) for the blob that follows. */
  private open(line: string): void {
    const file = this.files[this.index];
    const [id, type, size] = line.split(" ");
    const bytes = Number(size);
    if (file === undefined || id !== file.id || type !== "blob")
      throw new Error(
        `git did not return the blob of ${file?.path ?? "a file"}`,
      );
    if (!Number.isSafeInteger(bytes) || bytes < 0)
      throw new Error(`git returned no size for ${file.path}`);
    const target = resolve(this.folder, ...file.path.split("/"));
    if (!target.startsWith(this.base))
      throw new Error(`${file.path} is outside the factory's folder`);
    mkdirSync(dirname(target), { recursive: true });
    this.fd = openSync(target, "wx");
    if (file.mode === "100755") chmodSync(target, 0o755);
    this.left = bytes;
    if (bytes === 0) this.endBlob();
  }

  private writeBody(chunk: Buffer, at: number): number {
    const left = this.left ?? 0;
    const take = Math.min(left, chunk.length - at);
    if (this.fd !== undefined) writeAll(this.fd, chunk.subarray(at, at + take));
    this.left = left - take;
    if (this.left === 0) this.endBlob();
    return at + take;
  }

  private endBlob(): void {
    this.closeFile();
    this.left = undefined;
    this.lineEnd = true;
  }

  private closeFile(): void {
    if (this.fd === undefined) return;
    closeSync(this.fd);
    this.fd = undefined;
  }
}
