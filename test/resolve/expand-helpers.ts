/** The factories and helpers shared by the tests of expanded graphs. */
import { expect } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import type {
  EffectiveFactory,
  Json,
  JsonObject,
  LeafStage,
  ScopeStage,
} from "../../src/model/types.js";
import { renderEffective } from "../../src/resolve/render.js";
import { Fixture } from "../helpers/fixture.js";
import { writeTestRegistry } from "../helpers/registry.js";

export const F = "factory.yaml";
const created: Fixture[] = [];

/** Removes every fixture `factory` made. */
export function cleanupFixtures(): void {
  for (const f of created) f.cleanup();
}

/** A minimal factory (local foreman) with the test registry at `../registry`. */
export function factory(
  blueprint: unknown,
  workers: Record<string, string> = {},
): Fixture {
  const f = Fixture.copy("minimal");
  created.push(f);
  writeTestRegistry(f.path("../registry"));
  f.set(F, ["x-ofs"], { sources: [{ path: "../registry" }] });
  if (blueprint !== undefined) f.set(F, ["blueprint"], blueprint);
  for (const [name, text] of Object.entries(workers))
    f.write(`workers/${name}/worker.md`, text);
  return f;
}

/** Wraps an import into a local graph: foreman -> work (the import) -> end. */
export function imported(wrapper: JsonObject): JsonObject {
  return {
    worker: "foreman",
    start: { to: "work" },
    stages: { work: { extends: "warp/loop@^2", ...wrapper, to: "end" } },
  };
}

export async function resolveOk(f: Fixture): Promise<EffectiveFactory> {
  const result = await validateFactory(f.root);
  expect(result.diagnostics).toEqual([]);
  if (!result.effective) throw new Error("no effective factory");
  return result.effective;
}

export async function snapshot(f: Fixture): Promise<Json> {
  const e = await resolveOk(f);
  const json = renderEffective(e);
  const text = JSON.stringify(json);
  expect(text).not.toContain(f.root);
  expect(text).not.toMatch(/\/Users\/|\/home\/|\/private\/|\/tmp\/|[A-Z]:\\/);
  return json;
}

export function scopeOf(e: EffectiveFactory, name: string): ScopeStage {
  const find = (
    stages: Record<string, ScopeStage | LeafStage>,
  ): ScopeStage | undefined => {
    for (const s of Object.values(stages)) {
      if (s.name === name && s.kind === "scope") return s;
      if (s.kind === "scope") {
        const inner = find(s.scope.stages);
        if (inner) return inner;
      }
    }
    return undefined;
  };
  const found = find(e.blueprint!.root.stages);
  if (!found) throw new Error(`no scope stage ${name}`);
  return found;
}

export function leaf(e: EffectiveFactory, name: string): LeafStage {
  const walk = (
    stages: Record<string, ScopeStage | LeafStage>,
  ): LeafStage | undefined => {
    for (const s of Object.values(stages)) {
      if (s.name === name && s.kind === "leaf") return s;
      if (s.kind === "scope") {
        const inner = walk(s.scope.stages);
        if (inner) return inner;
      }
    }
    return undefined;
  };
  const found = walk(e.blueprint!.root.stages);
  if (!found) throw new Error(`no leaf stage ${name}`);
  return found;
}

export const MAKER_LOCAL = `---
extends: warp/crew/maker@^1
---
`;
