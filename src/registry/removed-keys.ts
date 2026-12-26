/**
 * Keys that were removed from the machine's config (docs/removed.md). A file that still has one is
 * read as if it had not, for one version, and a warning says that the key does nothing now.
 */
import { z } from "zod";

/**
 * What holds in the place of each removed key, by its path in the file: `limits.parallelRuns`. A `*`
 * in it is any key, for a mapping whose keys a person names: `adapters.*.capabilities.hooks`.
 */
const REMOVED = new Map<string, string>();

const Mapping = z.record(z.string(), z.unknown());

/** The schema of a removed key: any value is accepted. `now` says what holds in its place. */
export function removedKey(path: string, now: string) {
  REMOVED.set(path, now);
  return z.unknown().optional();
}

/** Each place of a config that `path` names and that holds a value, whatever it is. */
function placesOf(config: unknown, path: readonly string[]): string[][] {
  const [key, ...rest] = path;
  if (key === undefined) return [[]];
  const held = Mapping.safeParse(config).data ?? {};
  return (key === "*" ? Object.keys(held) : [key])
    .filter((name) => held[name] !== undefined)
    .flatMap((name) =>
      placesOf(held[name], rest).map((place) => [name, ...place]),
    );
}

/** One sentence for each removed key the config still has. */
export const removedKeys = (config: unknown): string[] =>
  [...REMOVED].flatMap(([path, now]) =>
    placesOf(config, path.split(".")).map(
      (place) => `${place.join(".")} does nothing now: ${now}; remove it`,
    ),
  );
