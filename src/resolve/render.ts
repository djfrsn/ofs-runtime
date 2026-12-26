/**
 * A stable, path-free rendering of an `EffectiveFactory` for `ofs resolve` and snapshot
 * tests: workers with their resolved base, the expanded blueprint graph, and the resolved
 * components. Leaves out `root` and `loaded` (machine-local).
 */
import type {
  Edge,
  EffectiveFactory,
  EffectiveWorker,
  Gate,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";
import { entriesByKey } from "../load/json.js";

function edge(e: Edge): JsonObject {
  const out: JsonObject = { to: e.to };
  if (e.when !== undefined) out["when"] = e.when;
  if (Object.keys(e.ext).length > 0) out["ext"] = e.ext;
  return out;
}

function gate(g: Gate): JsonObject {
  const out: JsonObject = { name: g.name };
  if (g.when !== undefined) out["when"] = g.when;
  out["prompt"] = g.prompt;
  out["outputs"] = g.outputs;
  if (Object.keys(g.ext).length > 0) out["ext"] = g.ext;
  return out;
}

function stage(s: Stage, prompts: boolean): JsonObject {
  const out: JsonObject = { name: s.name, kind: s.kind, worker: s.worker };
  if (s.importedFrom !== undefined) out["importedFrom"] = s.importedFrom;
  if (s.displayName !== undefined) out["displayName"] = s.displayName;
  if (s.description !== undefined) out["description"] = s.description;
  if (s.inputs !== undefined) out["inputs"] = s.inputs;
  if (s.outputs !== undefined) out["outputs"] = s.outputs;
  if (s.gates.length > 0) out["gates"] = s.gates.map(gate);
  out["to"] = s.to.map(edge);
  if (Object.keys(s.ext).length > 0) out["ext"] = s.ext;
  if (s.kind === "leaf") {
    if (prompts) out["prompt"] = s.prompt;
    if (prompts && s.reviewRules !== undefined)
      out["reviewRules"] = s.reviewRules;
  } else {
    out["scope"] = scope(s.scope, prompts);
  }
  return out;
}

function scope(s: Scope, prompts: boolean): JsonObject {
  return {
    name: s.name,
    worker: s.worker,
    start: s.start.map(edge),
    stages: Object.values(s.stages).map((st) => stage(st, prompts)),
  };
}

function worker(w: EffectiveWorker, prompts: boolean): JsonObject {
  const out: JsonObject = { id: w.id, local: w.local, role: w.role };
  if (w.sharedBase !== undefined) out["sharedBase"] = w.sharedBase;
  if (w.description !== undefined) out["description"] = w.description;
  out["harness"] = { ...w.harness };
  if (w.runner !== undefined) out["runner"] = w.runner;
  out["secrets"] = w.secrets;
  out["mcpServers"] = w.mcpServers;
  out["requiredRepos"] = w.requiredRepos;
  out["hooks"] = w.hooks;
  if (w.networkPolicy !== undefined) out["networkPolicy"] = w.networkPolicy;
  if (Object.keys(w.ext).length > 0) out["ext"] = w.ext;
  if (prompts) out["prompt"] = w.prompt;
  return out;
}

export interface RenderOptions {
  /** Include worker and stage prompt text (default true). */
  prompts?: boolean;
}

/** The expanded factory as plain JSON, in a stable order. */
export function renderEffective(
  e: EffectiveFactory,
  options: RenderOptions = {},
): JsonObject {
  const prompts = options.prompts ?? true;
  const out: JsonObject = { name: e.name };
  if (e.description !== undefined) out["description"] = e.description;
  out["foreman"] = e.foreman;
  out["components"] = e.components.map((c) => ({
    kind: c.kind,
    ref: c.ref,
    version: c.version,
    source: c.source,
  }));
  out["workers"] = entriesByKey(e.workers).map(([, w]) => worker(w, prompts));
  if (e.blueprint) out["blueprint"] = scope(e.blueprint.root, prompts);
  return out;
}

function edgeText(edges: Edge[]): string {
  return edges
    .map((e) => (e.when === undefined ? e.to : `${e.to}?`))
    .join(", ");
}

function scopeLines(s: Scope, indent: string, lines: string[]): void {
  lines.push(`${indent}start -> ${edgeText(s.start)}`);
  for (const st of Object.values(s.stages)) {
    const from = st.importedFrom ? `, from ${st.importedFrom}` : "";
    const gates =
      st.gates.length > 0
        ? `, gates: ${st.gates.map((g) => (g.when === undefined ? g.name : `${g.name}?`)).join(", ")}`
        : "";
    lines.push(
      `${indent}${st.name} [${st.kind}, worker ${st.worker}${from}${gates}] -> ${edgeText(st.to)}`,
    );
    if (st.kind === "scope") scopeLines(st.scope, `${indent}  `, lines);
  }
}

/** A short human-readable summary: components, workers and the graph (`?` marks a conditional edge or gate). */
export function renderEffectiveText(e: EffectiveFactory): string {
  const lines: string[] = [`factory ${e.name}`, `foreman: ${e.foreman}`];
  lines.push("components:");
  if (e.components.length === 0) lines.push("  (none)");
  for (const c of e.components)
    lines.push(`  ${c.kind} ${c.ref} -> ${c.version} (${c.source})`);
  lines.push("workers:");
  for (const [id, w] of entriesByKey(e.workers)) {
    const base = w.sharedBase ? `, base ${w.sharedBase}` : "";
    lines.push(
      `  ${id} [${w.local ? "local" : "shared"}, ${w.role}${base}] ${w.harness.type}/${w.harness.model}${w.harness.reasoningLevel ? ` (${w.harness.reasoningLevel})` : ""}`,
    );
  }
  if (e.blueprint) {
    lines.push(`blueprint (root worker ${e.blueprint.root.worker}):`);
    scopeLines(e.blueprint.root, "  ", lines);
  }
  return lines.join("\n") + "\n";
}
