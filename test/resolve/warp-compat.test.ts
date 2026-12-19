/**
 * Compatibility with Warp's public component repository (warpdotdev/factory-components).
 * Skipped unless OFS_TEST_WARP_COMPONENTS points at a local clone of it. Assertions are on
 * structure only (stage names, counts, versions): no text of that repository is kept here.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import type { EffectiveFactory, Scope } from "../../src/model/types.js";
import { checkEffective } from "../../src/resolve/check.js";

const clone = process.env["OFS_TEST_WARP_COMPONENTS"];
const holders: string[] = [];
afterAll(() =>
  holders.forEach((h) => rmSync(h, { recursive: true, force: true })),
);

function factory(yaml: string, workers: Record<string, string>): string {
  const holder = mkdtempSync(join(tmpdir(), "ofs-m2-warp-"));
  holders.push(holder);
  const root = join(holder, "factory");
  mkdirSync(root);
  writeFileSync(join(root, "factory.yaml"), yaml);
  for (const [name, text] of Object.entries(workers)) {
    mkdirSync(join(root, "workers", name), { recursive: true });
    writeFileSync(join(root, "workers", name, "worker.md"), text);
  }
  return root;
}

const HEADER = `schemaVersion: "0.2.0"
name: warp-compat
repositories:
  - owner: example
    name: app
workerDefaults:
  model: default-model
`;

async function resolve(root: string): Promise<EffectiveFactory> {
  const result = await validateFactory(root, { sources: [{ path: clone! }] });
  expect(result.diagnostics).toEqual([]);
  expect(result.effective).toBeDefined();
  expect(checkEffective(result.effective!)).toEqual([]);
  return result.effective!;
}

function allStages(scope: Scope, out: string[] = []): string[] {
  for (const stage of Object.values(scope.stages)) {
    out.push(stage.name);
    if (stage.kind === "scope") allStages(stage.scope, out);
  }
  return out;
}

function prompts(e: EffectiveFactory): string[] {
  const out = Object.values(e.workers).map((w) => w.prompt);
  const walk = (scope: Scope): void => {
    for (const stage of Object.values(scope.stages)) {
      if (stage.kind === "leaf") out.push(stage.prompt);
      else walk(stage.scope);
    }
  };
  if (e.blueprint) walk(e.blueprint.root);
  return out;
}

const TAG = /^\s*<\/?(slot|choice|when|default)\b/m;

describe.skipIf(clone === undefined || clone === "")(
  "Warp factory-components compatibility",
  () => {
    it("a factory whose blueprint extends warp/core@^1 resolves and passes checkEffective", async () => {
      const e = await resolve(
        factory(`${HEADER}blueprint:\n  extends: warp/core@^1\n`, {}),
      );
      expect(e.components.find((c) => c.kind === "blueprint")?.ref).toBe(
        "warp/core@^1",
      );
      expect(e.foreman).toMatch(/^warp\/core\//);
      expect(
        Object.keys(e.workers).every((id) => id.startsWith("warp/core/")),
      ).toBe(true);
      const names = allStages(e.blueprint!.root);
      expect(names.length).toBeGreaterThan(2);
      expect(new Set(names).size).toBe(names.length);
      for (const text of prompts(e)) {
        expect(text.trim()).not.toBe("");
        expect(text).not.toMatch(TAG);
      }
    });

    it("imported as a scope stage beside a local foreman, with a local worker replacing a shared one", async () => {
      const yaml = `${HEADER}blueprint:
  worker: foreman
  start:
    to: engineering
  stages:
    engineering:
      extends: warp/core@^1
      workers:
        warp/core/task-worker: task-worker
      to: end
`;
      const e = await resolve(
        factory(yaml, {
          foreman: "---\nworkerRole: foreman\n---\nRoute requests.\n",
          "task-worker":
            "---\nextends: warp/core/task-worker@^1\n---\nFollow the local conventions.\n",
        }),
      );
      expect(e.foreman).toBe("foreman");
      const engineering = e.blueprint!.root.stages["engineering"]!;
      expect(engineering.kind).toBe("scope");
      // The shared foreman drives only the imported scope, so it is an ordinary worker here.
      expect(e.workers[engineering.worker]!.role).not.toBe("foreman");
      expect(e.workers["task-worker"]!.sharedBase).toMatch(
        /^warp\/core\/task-worker@1\./,
      );
      expect(e.workers["task-worker"]!.prompt).toContain(
        "Follow the local conventions.",
      );
      expect(e.workers["warp/core/task-worker"]).toBeUndefined();
      for (const text of prompts(e)) expect(text).not.toMatch(TAG);
    });
  },
);
