/**
 * Looks up shared components in the configured sources, selects versions, parses the
 * definition files leniently, and records what was resolved for
 * `EffectiveFactory.components`.
 */
import type { JsonObject, ResolvedComponent } from "../model/types.js";
import { ResolveError } from "./errors.js";
import { type ParsedPrompt, parsePrompt, PromptSyntaxError } from "./params.js";
import {
  type ComponentKind,
  type ComponentRef,
  parseRef,
  sharedId,
} from "./refs.js";
import { parseDefinition } from "./sources/registry.js";
import {
  type ComponentSource,
  type ComponentVersion,
  locate,
} from "./sources/index.js";
import { selectVersion } from "./versions.js";

export interface Resolved {
  ref: ComponentRef;
  source: ComponentSource;
  version: ComponentVersion;
  /** Every version the winning source holds. */
  available: string[];
  /** `warp/<name>@<version>`. */
  resolved: string;
}

export interface SharedWorkerDef extends Resolved {
  /** Versionless id, `warp/<roster>/<name>`. */
  id: string;
  data: JsonObject;
  prompt: ParsedPrompt;
}

export interface SharedBlueprintDef extends Resolved {
  /** The `blueprint` mapping of `blueprint.yaml`. */
  graph: JsonObject;
  /** Reads a file relative to the blueprint's directory (prompt files). */
  readFile(rel: string): string;
}

/** Parses a component prompt, reporting malformed tags as `extends/invalid-component`. */
export function parseComponentPrompt(
  text: string,
  where: string,
): ParsedPrompt {
  try {
    return parsePrompt(text);
  } catch (err) {
    if (err instanceof PromptSyntaxError)
      throw new ResolveError(
        "extends/invalid-component",
        `${where}: ${err.message}`,
      );
    throw err;
  }
}

export class ComponentResolver {
  readonly sources: readonly ComponentSource[];
  private readonly byRef = new Map<string, Resolved>();
  private readonly workers = new Map<string, SharedWorkerDef>();
  private readonly blueprints = new Map<string, SharedBlueprintDef>();
  private readonly recorded = new Map<string, ResolvedComponent>();

  constructor(sources: readonly ComponentSource[]) {
    this.sources = sources;
  }

  resolve(raw: string, kind: ComponentKind): Resolved {
    const key = `${kind}:${raw}`;
    const cached = this.byRef.get(key);
    if (cached) return cached;
    const ref = parseRef(raw, kind);
    const { source, versions } = locate(this.sources, kind, ref.name, raw);
    const available = versions.map((v) => v.version);
    const chosen = selectVersion(ref.selector, available, raw);
    const version = versions.find((v) => v.version === chosen)!;
    const result: Resolved = {
      ref,
      source,
      version,
      available,
      resolved: `${sharedId(ref)}@${chosen}`,
    };
    this.byRef.set(key, result);
    const component: ResolvedComponent = {
      kind,
      ref: raw,
      version: chosen,
      source: source.description,
    };
    this.recorded.set(`${kind}\n${raw}`, component);
    return result;
  }

  worker(raw: string): SharedWorkerDef {
    const r = this.resolve(raw, "worker");
    const cached = this.workers.get(r.resolved);
    if (cached) return { ...cached, ...r };
    const where = `${r.resolved} (${r.source.description}: ${r.version.dir}/${r.version.file})`;
    const { data, body } = parseDefinition(
      "worker",
      r.source.readFile(r.version, r.version.file),
      where,
    );
    const def: SharedWorkerDef = {
      ...r,
      id: sharedId(r.ref),
      data,
      prompt: parseComponentPrompt(body, where),
    };
    this.workers.set(r.resolved, def);
    return def;
  }

  blueprint(raw: string): SharedBlueprintDef {
    const r = this.resolve(raw, "blueprint");
    const cached = this.blueprints.get(r.resolved);
    if (cached) return { ...cached, ...r };
    const where = `${r.resolved} (${r.source.description}: ${r.version.dir}/${r.version.file})`;
    const { data } = parseDefinition(
      "blueprint",
      r.source.readFile(r.version, r.version.file),
      where,
    );
    const graph = data["blueprint"];
    if (typeof graph !== "object" || graph === null || Array.isArray(graph)) {
      throw new ResolveError(
        "extends/invalid-component",
        `${where}: has no \`blueprint\` mapping`,
      );
    }
    const def: SharedBlueprintDef = {
      ...r,
      graph,
      readFile: (rel) => r.source.readFile(r.version, rel),
    };
    this.blueprints.set(r.resolved, def);
    return def;
  }

  /** Resolved components, sorted by kind, then reference. */
  components(): ResolvedComponent[] {
    return [...this.recorded.values()].toSorted((a, b) =>
      a.kind === b.kind
        ? a.ref < b.ref
          ? -1
          : a.ref > b.ref
            ? 1
            : 0
        : a.kind === "blueprint"
          ? -1
          : 1,
    );
  }

  /** Warnings the sources collected (for example a failed refresh). */
  warnings(): string[] {
    return this.sources.flatMap((s) => s.warnings);
  }
}
