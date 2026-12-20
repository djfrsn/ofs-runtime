/**
 * Where git component sources are cached. A module of its own so that the machine config can
 * name the default without loading the sources themselves, and with them the loader, the
 * schemas and Ajv: every command reads the machine config, and most of them resolve no
 * component (decision D-start-3). `sources/index.ts` re-exports it.
 */
import { homedir } from "node:os";
import { join } from "node:path";

/** `$OFS_HOME/cache/components`, with `$OFS_HOME` defaulting to `~/.ofs`. */
export function defaultCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  const home =
    env["OFS_HOME"] && env["OFS_HOME"].trim() !== ""
      ? env["OFS_HOME"]
      : join(homedir(), ".ofs");
  return join(home, "cache", "components");
}
