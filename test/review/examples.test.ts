/**
 * The example factory validates, no factory shipped in this repository mixes roles, and every
 * `roles` mapping in docs/review.md and docs/config.md is a valid machine config.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/registry/config.js";
import { cli, useTemp } from "../runtime/helpers.js";
import { writeRoles } from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

/** `factory/` and every directory under `examples/` that holds a `factory.yaml`. Paths are relative to the repository root. */
function shippedFactories(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    if (existsSync(join(dir, "factory.yaml"))) {
      found.push(dir);
      return;
    }
    for (const entry of readdirSync(dir, { withFileTypes: true }))
      if (entry.isDirectory()) walk(`${dir}/${entry.name}`);
  };
  walk("examples");
  return [...found, "factory"];
}

describe("examples", () => {
  it("examples/review-factory is valid with every role mapped, with some and with none", async () => {
    // Every worker of the example declares a role, so no worker is left on the factory's own
    // model: no `roles/partial`, with or without a machine config.
    const bare = await cli(["validate", "examples/review-factory"], {
      home: temp("home"),
    });
    expect(bare.code, bare.out + bare.err).toBe(0);
    expect(bare.out).toBe("valid (0 errors, 0 warnings)\n");
    const home = temp("home");
    writeRoles(home, ANTHROPIC_ONLY);
    const mapped = await cli(["validate", "examples/review-factory"], { home });
    expect(mapped.code, mapped.out).toBe(0);
    expect(mapped.out).not.toContain("roles/partial");
    // A role this machine does not map resolves by default (D-harness-detect-2).
    writeRoles(home, { worker: ANTHROPIC_ONLY["worker"]! });
    const partly = await cli(["validate", "examples/review-factory"], { home });
    expect(partly.code, partly.out).toBe(0);
    expect(partly.out).not.toContain("roles/unmapped");
  });

  it("every factory shipped in this repository is valid and declares roles on all of its workers or on none", async () => {
    const roots = shippedFactories();
    expect(roots).toEqual(
      expect.arrayContaining([
        "examples/review-factory",
        "examples/sample-factory",
        "examples/bench/factory",
        "factory",
      ]),
    );
    const home = temp("home");
    for (const root of roots) {
      const out = await cli(["validate", root, "--json"], { home });
      const parsed = JSON.parse(out.out) as {
        valid: boolean;
        diagnostics: Array<{ code: string }>;
      };
      expect(parsed.valid, `${root}: ${out.out}${out.err}`).toBe(true);
      expect(
        parsed.diagnostics.map((d) => d.code),
        root,
      ).not.toContain("roles/partial");
    }
  });

  for (const doc of ["docs/review.md", "docs/config.md"]) {
    it(`every roles example in ${doc} is a valid machine config`, () => {
      const blocks = [
        ...readFileSync(doc, "utf8").matchAll(/```yaml\n([\s\S]*?)```/g),
      ]
        .map((m) => m[1] as string)
        .filter((b) => /^roles:/m.test(b));
      expect(blocks.length).toBeGreaterThan(0);
      for (const block of blocks) {
        const roles = (parse(block) as { roles: unknown }).roles;
        expect(() => parseConfig({ roles }), block).not.toThrow();
      }
    });
  }
});
