/**
 * Loads a leaf stage's `prompt: { file }` (§5.3: "pointing to an existing file inside the
 * Factory root"). The file must not be, or sit below, a symlink.
 */
import { posix } from "node:path";
import type { Diagnostic } from "../model/types.js";
import { diag } from "../load/codes.js";
import { readText, walkPath } from "../load/fs.js";
import { isAbsoluteForAnyOs } from "../load/rules/hooks.js";

/** Normalises a factory-relative path, or returns `undefined` if it leaves the root. */
export function insideRoot(rel: string): string | undefined {
  if (isAbsoluteForAnyOs(rel) || /^[A-Za-z]:/.test(rel)) return undefined;
  const normalised = posix.normalize(rel.replace(/\\/g, "/"));
  if (
    normalised === ".." ||
    normalised.startsWith("../") ||
    normalised === "." ||
    normalised === ""
  )
    return undefined;
  return normalised.replace(/^\.\//, "");
}

export function loadPromptFile(
  root: string,
  rel: string,
  file: string,
  pointer: string,
  diagnostics: Diagnostic[],
): string | undefined {
  const target = insideRoot(rel);
  if (target === undefined) {
    diagnostics.push(
      diag(
        "blueprint/prompt-file-outside-root",
        `prompt file ${JSON.stringify(rel)} must be a relative path inside the factory root`,
        { file, pointer },
      ),
    );
    return undefined;
  }
  const { kind, at } = walkPath(root, target);
  if (kind === "symlink") {
    diagnostics.push(
      diag(
        "file/symlink",
        `prompt file path component ${JSON.stringify(at)} is a symlink; symlinks are not followed`,
        { file, pointer },
      ),
    );
    return undefined;
  }
  if (kind !== "file") {
    diagnostics.push(
      diag(
        "blueprint/prompt-file-missing",
        `prompt file ${JSON.stringify(target)} does not exist or is not a regular file`,
        { file, pointer },
      ),
    );
    return undefined;
  }
  return readText(root, target, diagnostics);
}
