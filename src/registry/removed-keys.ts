/**
 * Keys that were removed from the machine's config (docs/removed.md). A file that still has one is
 * read as if it had not, for one version, and a warning says that the key does nothing now.
 */
import { z } from "zod";

/** What holds in the place of each removed key, by its path in the file: `limits.parallelRuns`. */
const REMOVED = new Map<string, string>();

const Mapping = z.record(z.string(), z.unknown());

/** The schema of a removed key: any value is accepted. `now` says what holds in its place. */
export function removedKey(path: string, now: string) {
  REMOVED.set(path, now);
  return z.unknown().optional();
}

/** Whether a config has a key at `path`, whatever its value. */
function has(config: unknown, path: readonly string[]): boolean {
  const [key, ...rest] = path;
  if (key === undefined) return true;
  const held = Mapping.safeParse(config).data?.[key];
  return held !== undefined && has(held, rest);
}

/** One sentence for each removed key the config still has. */
export const removedKeys = (config: unknown): string[] =>
  [...REMOVED]
    .filter(([path]) => has(config, path.split(".")))
    .map(([path, now]) => `${path} does nothing now: ${now}; remove it`);
