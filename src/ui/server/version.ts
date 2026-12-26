/**
 * The version the control room shows: the newest release the build is at or after, which
 * `scripts/build-release.mjs` writes beside the page, and else the one in `package.json`, which a
 * release changes on its own commit and not on main.
 */
import { readFileSync } from "node:fs";
import { isObject, isString } from "../../load/json.js";

/** Undefined for a file that is not there, is no JSON or names no version. */
function versionIn(file: URL): string | undefined {
  try {
    const read: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (isObject(read) && isString(read["version"])) return read["version"];
  } catch {
    // Said by the caller's next choice.
  }
  return undefined;
}

/** `folder` is the package's own, with a `/` at its end. */
export const shownVersion = (folder: URL): string =>
  versionIn(new URL("dist/app/release.json", folder)) ??
  versionIn(new URL("package.json", folder)) ??
  "0.0.0";
