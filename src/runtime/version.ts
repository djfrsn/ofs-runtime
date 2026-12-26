/**
 * This build's version: what `ofs --version`, the runner, the control room and every record that
 * names the runtime say. `ofs --version` is the shortest run there is, so this reads with the
 * repository's own JSON guards and loads no schema library (decision 371).
 */
import { readFileSync } from "node:fs";
import { isObject, isString } from "../load/json.js";

function versionIn(file: string): string | undefined {
  try {
    const read: unknown = JSON.parse(
      readFileSync(new URL(file, import.meta.url), "utf8"),
    );
    if (isObject(read) && isString(read["version"])) return read["version"];
  } catch {
    // fall through
  }
  return undefined;
}

/**
 * The build writes `dist/app/release.json` when it knows a release (`scripts/build-release.mjs`);
 * the source tree has none and says what `package.json` says. Both paths hold from `dist/runtime/`,
 * from the bundle in `dist/cli/` and from `src/runtime/`. Read once, at the start: a later build in
 * the same folder does not change what runs.
 */
const version =
  versionIn("../app/release.json") ??
  versionIn("../../package.json") ??
  "0.0.0";

export function packageVersion(): string {
  return version;
}
