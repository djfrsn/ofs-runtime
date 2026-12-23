/** The files of a plugin's package: listing them, copying them and their digest. */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { PluginError } from "./errors.js";

/** What a package may hold at most. */
export const PACKAGE_LIMITS = { files: 10_000, bytes: 100 * 1024 * 1024 };

/** Folders that installing from a folder does not copy, at any depth. */
const NOT_COPIED: readonly string[] = [".git", "node_modules"];

/**
 * Every file under `root`, as sorted paths with `/` between the parts. A link is refused: what it
 * leads to could change without the digest changing.
 */
function filesOf(root: string, leftOut: readonly string[] = []): string[] {
  const files: string[] = [];
  let bytes = 0;
  const folders = [""];
  for (let at = folders.pop(); at !== undefined; at = folders.pop()) {
    for (const entry of readdirSync(join(root, at), { withFileTypes: true })) {
      if (leftOut.includes(entry.name)) continue;
      const path = at === "" ? entry.name : `${at}/${entry.name}`;
      if (entry.isDirectory()) {
        folders.push(path);
        continue;
      }
      if (!entry.isFile())
        throw new PluginError(
          `${JSON.stringify(path)} is a link or a special file; an installed package holds only files and folders`,
        );
      files.push(path);
      bytes += statSync(join(root, path)).size;
      if (files.length > PACKAGE_LIMITS.files || bytes > PACKAGE_LIMITS.bytes)
        throw new PluginError(
          `the package is over the limit of ${PACKAGE_LIMITS.files} files or ${PACKAGE_LIMITS.bytes} bytes`,
        );
    }
  }
  return files.toSorted();
}

/** Copies the package's files, without `.git` and `node_modules`. */
export function copyPackage(from: string, to: string): void {
  for (const path of filesOf(from, NOT_COPIED)) {
    mkdirSync(dirname(join(to, path)), { recursive: true });
    copyFileSync(join(from, path), join(to, path));
  }
}

/** The digest of every file's path and content under `root`: `sha256-<hex>`. */
export function packageDigest(root: string): string {
  const hash = createHash("sha256");
  for (const path of filesOf(root)) {
    const content = readFileSync(join(root, path));
    hash.update(`${JSON.stringify([path, content.length])}\n`);
    hash.update(content);
  }
  return `sha256-${hash.digest("hex")}`;
}
