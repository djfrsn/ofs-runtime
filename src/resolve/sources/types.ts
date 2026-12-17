import type { ComponentKind } from '../refs.js';

/** One stored version of a component. */
export interface ComponentVersion {
  version: string;
  /** Directory of this version, relative to the source root, with `/` separators. */
  dir: string;
  /** The definition file (`blueprint.yaml` or `agent.md`), relative to `dir`. */
  file: string;
}

/**
 * Where shared components come from. Implementations never follow symlinks and throw
 * `ResolveError` (`extends/source-unavailable`, `extends/invalid-component`) on failure.
 */
export interface ComponentSource {
  /** Human-readable, without machine-local absolute paths: `path:../components`, `git:owner/repo@ref`. */
  readonly description: string;
  /** The stored versions of a component; empty when this source does not hold it. */
  listVersions(kind: ComponentKind, name: string): ComponentVersion[];
  /** Reads a text file of one version; `rel` is relative to the version's directory. */
  readFile(version: ComponentVersion, rel: string): string;
  /** Non-fatal problems met while opening the source (for example a failed refresh). */
  readonly warnings: string[];
}
