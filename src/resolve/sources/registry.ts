/**
 * A local registry directory:
 *
 *   blueprints/<name>/blueprint.yaml            current line (any version)
 *   blueprints/<name>@<major>/blueprint.yaml    maintenance line of the same blueprint
 *   workers/<roster>/<name>/agent.md            likewise for workers
 *   workers/<roster>/<name>@<major>/agent.md
 *
 * Each directory holds one version, declared by `version` in the definition file.
 * Symlinks are never followed.
 */
import { posix } from "node:path";
import clean from "semver/functions/clean.js";
import eq from "semver/functions/eq.js";
import major from "semver/functions/major.js";
import rcompare from "semver/functions/rcompare.js";
import valid from "semver/functions/valid.js";
import type { Diagnostic, JsonObject } from "../../model/types.js";
import { parseMarkdownWithFrontmatter } from "../../load/frontmatter.js";
import {
  type Entry,
  entryKind,
  listEntries,
  readText,
  walkPath,
} from "../../load/fs.js";
import { isString } from "../../load/json.js";
import { parseYamlMapping } from "../../load/yaml.js";
import { ResolveError } from "../errors.js";
import type { ComponentKind } from "../refs.js";
import type { ComponentSource, ComponentVersion } from "./types.js";

const MAJOR_SUFFIX = /^(0|[1-9]\d*)$/;

function firstProblem(diagnostics: Diagnostic[]): string {
  const d = diagnostics[0];
  return d
    ? `${d.message}${d.pointer ? ` at ${d.pointer}` : ""}`
    : "unknown problem";
}

/** A component definition as read: its mapping, and the Markdown body of a worker. */
interface ComponentDefinition {
  data: JsonObject;
  /** Empty for a blueprint. */
  body: string;
}

/** Parses a component definition leniently: YAML or frontmatter, no schema. */
export function parseDefinition(
  kind: ComponentKind,
  text: string,
  where: string,
): ComponentDefinition {
  const diagnostics: Diagnostic[] = [];
  if (kind === "blueprint") {
    const data = parseYamlMapping(
      text,
      { file: where, emptyIsObject: false },
      diagnostics,
    );
    if (data === undefined || diagnostics.some((d) => d.severity === "error")) {
      throw new ResolveError(
        "extends/invalid-component",
        `${where}: ${firstProblem(diagnostics)}`,
      );
    }
    return { data, body: "" };
  }
  const doc = parseMarkdownWithFrontmatter(text, where, diagnostics);
  if (doc === undefined || diagnostics.some((d) => d.severity === "error")) {
    throw new ResolveError(
      "extends/invalid-component",
      `${where}: ${firstProblem(diagnostics)}`,
    );
  }
  return doc;
}

/** A path relative to a component directory that stays inside it, or `undefined`. */
function insideComponent(rel: string): string | undefined {
  if (rel.startsWith("/") || rel.includes("\\") || /^[A-Za-z]:/.test(rel))
    return undefined;
  const normalised = posix.normalize(rel);
  if (
    normalised === ".." ||
    normalised.startsWith("../") ||
    normalised === "." ||
    normalised === ""
  )
    return undefined;
  return normalised.replace(/^\.\//, "");
}

export class RegistrySource implements ComponentSource {
  /** Absolute path of the registry directory. */
  private readonly root: string;
  /** How the source is shown (never a machine-local absolute path). */
  readonly description: string;
  readonly warnings: string[] = [];
  private readonly cache = new Map<string, ComponentVersion[]>();

  /**
   * @param root absolute path of the registry directory
   * @param description how the source is shown (never a machine-local absolute path)
   */
  constructor(root: string, description: string) {
    this.root = root;
    this.description = description;
  }

  private read(rel: string): string {
    const diagnostics: Diagnostic[] = [];
    const text = readText(this.root, rel, diagnostics);
    if (text === undefined)
      throw new ResolveError(
        "extends/invalid-component",
        `${this.description}: ${rel}: ${firstProblem(diagnostics)}`,
      );
    return text;
  }

  private checkRoot(): void {
    const kind = entryKind(this.root, "");
    if (kind === "dir") return;
    const what =
      kind === "missing"
        ? "does not exist"
        : kind === "symlink"
          ? "is a symlink (symlinks are not followed)"
          : "is not a readable directory";
    throw new ResolveError(
      "extends/source-unavailable",
      `component source ${this.description} ${what}`,
    );
  }

  listVersions(kind: ComponentKind, name: string): ComponentVersion[] {
    const key = `${kind}:${name}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    this.checkRoot();
    // `<roster>/<name>` for a worker: the last segment is the component's own name.
    const slash = name.lastIndexOf("/");
    const base = name.slice(slash + 1);
    const parent =
      kind === "blueprint"
        ? "blueprints"
        : `workers/${name.slice(0, Math.max(slash, 0))}`;
    const found: ComponentVersion[] = [];
    const parentKind = walkPath(this.root, parent).kind;
    if (parentKind === "dir") {
      const entries = listEntries(this.root, parent, []) ?? [];
      for (const entry of entries) {
        const stored = this.storedVersion(kind, parent, base, entry);
        if (!stored) continue;
        const twin = found.find((v) => eq(v.version, stored.version));
        if (twin)
          throw new ResolveError(
            "extends/invalid-component",
            `${this.description}: ${stored.dir}/${stored.file}: version ${stored.version} is also stored in ${twin.dir}`,
          );
        found.push(stored);
      }
    } else if (parentKind === "symlink") {
      throw new ResolveError(
        "extends/invalid-component",
        `${this.description}: ${parent} is a symlink; symlinks are not followed`,
      );
    }
    found.sort((a, b) => rcompare(a.version, b.version));
    this.cache.set(key, found);
    return found;
  }

  /**
   * The version of component `base` stored in the directory entry `entry` of `parent`
   * (`<base>` or the maintenance line `<base>@<major>`), or `undefined` when the entry
   * holds none.
   */
  private storedVersion(
    kind: ComponentKind,
    parent: string,
    base: string,
    entry: Entry,
  ): ComponentVersion | undefined {
    const [entryName, suffix, extra] = entry.name.split("@");
    if (entryName !== base || extra !== undefined) return undefined;
    const dir = `${parent}/${entry.name}`;
    if (entry.kind === "symlink")
      throw new ResolveError(
        "extends/invalid-component",
        `${this.description}: ${dir} is a symlink; symlinks are not followed`,
      );
    if (entry.kind !== "dir") return undefined;
    if (suffix !== undefined && !MAJOR_SUFFIX.test(suffix)) {
      throw new ResolveError(
        "extends/invalid-component",
        `${this.description}: ${dir}: a maintenance line is named <name>@<major> with a plain non-negative integer major`,
      );
    }
    const file = kind === "blueprint" ? "blueprint.yaml" : "agent.md";
    if (walkPath(this.root, `${dir}/${file}`).kind !== "file") return undefined;
    const where = `${this.description}: ${dir}/${file}`;
    const { data } = parseDefinition(kind, this.read(`${dir}/${file}`), where);
    const version = data["version"];
    if (
      !isString(version) ||
      valid(version) === null ||
      clean(version) !== version
    ) {
      throw new ResolveError(
        "extends/invalid-component",
        `${where}: \`version\` must be a semantic version such as "1.0.0"`,
      );
    }
    if (suffix !== undefined && major(version) !== Number(suffix)) {
      throw new ResolveError(
        "extends/invalid-component",
        `${where}: version ${version} is not on the maintenance line @${suffix}`,
      );
    }
    return { version, dir, file };
  }

  readFile(version: ComponentVersion, rel: string): string {
    const inside = insideComponent(rel);
    if (inside === undefined) {
      throw new ResolveError(
        "extends/invalid-component",
        `${this.description}: ${version.dir}: ${JSON.stringify(rel)} must be a relative path inside the component directory`,
      );
    }
    return this.read(`${version.dir}/${inside}`);
  }
}
