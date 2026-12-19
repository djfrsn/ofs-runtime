/**
 * The ordered list of component sources for one factory: the factory's `x-ofs.sources`
 * first (paths relative to the factory root, `..` allowed), then the caller's sources
 * (machine config or CLI; absolute paths allowed). Sources open lazily, so nothing is read
 * or fetched until a reference needs it.
 */
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { LoadedFactory } from "../../model/types.js";
import { isObject, isString, objectList } from "../../load/json.js";
import { ResolveError } from "../errors.js";
import type { ComponentKind } from "../refs.js";
import { GitSource, type GitSourceSpec } from "./git.js";
import { RegistrySource } from "./registry.js";
import type { ComponentSource, ComponentVersion } from "./types.js";

export type { ComponentSource, ComponentVersion } from "./types.js";
export { GitSource, type GitSourceSpec, describeGit, gitUrl } from "./git.js";
export { RegistrySource } from "./registry.js";

/** A source as configured: a registry directory or a git repository. */
export type SourceSpec = { path: string } | GitSourceSpec;

export interface SourceOptions {
  /** Sources consulted after the factory's own `x-ofs.sources` (machine config, CLI). */
  sources?: SourceSpec[];
  /** Cache for git sources. Default `$OFS_HOME/cache/components` (`$OFS_HOME` defaults to `~/.ofs`). */
  cacheDir?: string;
  /** Fetch git sources again even when cached. */
  refresh?: boolean;
  /** Never fetch; git sources work only from the cache. */
  offline?: boolean;
}

/** `$OFS_HOME/cache/components`, with `$OFS_HOME` defaulting to `~/.ofs`. */
export function defaultCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  const home =
    env["OFS_HOME"] && env["OFS_HOME"].trim() !== ""
      ? env["OFS_HOME"]
      : join(homedir(), ".ofs");
  return join(home, "cache", "components");
}

/** A source that could not be configured; it fails when consulted (never a silent skip). */
class FailedSource implements ComponentSource {
  readonly description: string;
  private readonly error: ResolveError;
  readonly warnings: string[] = [];

  constructor(description: string, error: ResolveError) {
    this.description = description;
    this.error = error;
  }
  listVersions(): ComponentVersion[] {
    throw this.error;
  }
  readFile(): string {
    throw this.error;
  }
}

function gitSource(
  spec: GitSourceSpec,
  options: SourceOptions,
): ComponentSource {
  const cacheDir = options.cacheDir ?? defaultCacheDir();
  const opts = {
    cacheDir,
    ...(options.refresh ? { refresh: true } : {}),
    ...(options.offline ? { offline: true } : {}),
  };
  try {
    return new GitSource(spec, opts);
  } catch (err) {
    if (err instanceof ResolveError)
      return new FailedSource(`git:${spec.git}`, err);
    throw err;
  }
}

function factorySources(
  loaded: LoadedFactory,
  options: SourceOptions,
): ComponentSource[] {
  const xofs = loaded.factory.data["x-ofs"];
  if (!isObject(xofs)) return [];
  return objectList(xofs["sources"]).flatMap((entry): ComponentSource[] => {
    if (isString(entry["git"])) {
      const spec: GitSourceSpec = { git: entry["git"] };
      if (isString(entry["ref"])) spec.ref = entry["ref"];
      if (isString(entry["path"])) spec.path = entry["path"];
      return [gitSource(spec, options)];
    }
    if (isString(entry["path"]))
      return [
        new RegistrySource(
          resolve(loaded.root, ...entry["path"].split("/")),
          `path:${entry["path"]}`,
        ),
      ];
    return [];
  });
}

function callerSources(options: SourceOptions): ComponentSource[] {
  return (options.sources ?? []).map((spec) => {
    if ("git" in spec) return gitSource(spec, options);
    const dir = resolve(spec.path);
    return new RegistrySource(
      dir,
      `path:${isAbsolute(spec.path) ? basename(dir) : spec.path.replace(/\\/g, "/")}`,
    );
  });
}

export function openSources(
  loaded: LoadedFactory,
  options: SourceOptions = {},
): ComponentSource[] {
  return [...factorySources(loaded, options), ...callerSources(options)];
}

export interface Located {
  source: ComponentSource;
  versions: ComponentVersion[];
}

/**
 * The first source that holds the component wins; versions are not merged across
 * sources. Throws `extends/unresolved` when no source holds it.
 */
export function locate(
  sources: readonly ComponentSource[],
  kind: ComponentKind,
  name: string,
  ref: string,
): Located {
  for (const source of sources) {
    const versions = source.listVersions(kind, name);
    if (versions.length > 0) return { source, versions };
  }
  const searched =
    sources.length === 0
      ? "no component source is configured"
      : `searched ${sources.map((s) => s.description).join(", ")}`;
  throw new ResolveError(
    "extends/unresolved",
    `cannot resolve ${JSON.stringify(ref)}: ${searched}. Add a source to factory.yaml (x-ofs.sources: [{ path: ../components }] or [{ git: <owner>/<repo>, ref: <branch> }]) or pass --source`,
  );
}
