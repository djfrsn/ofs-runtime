/**
 * The M1 eval: one invalid case per rule with the exact diagnostics it must produce
 * (code and file, nothing else), plus valid cases proving rules do not fire wrongly.
 */
import { dirname } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CODES, type Code } from "../../src/load/codes.js";
import { validateFactory } from "../../src/load/index.js";
import { checkEffective } from "../../src/resolve/check.js";
import type { EffectiveFactory, Stage } from "../../src/model/types.js";
import { type Base, Fixture } from "../helpers/fixture.js";
import { AUTONOMY_CASES } from "./rule-cases/autonomy.js";
import { CHECKPOINT_CASES } from "./rule-cases/checkpoints.js";
import { COMMAND_CASES } from "./rule-cases/commands.js";
import { DELIVER_CASES } from "./rule-cases/deliver.js";
import { EDGE_GATE_CASES } from "./rule-cases/edge-gates.js";
import { COMPONENT_CASES } from "./rule-cases/components.js";
import { FACTORY_CASES } from "./rule-cases/factory.js";
import { FILE_CASES } from "./rule-cases/files.js";
import { FINALLY_CASES } from "./rule-cases/finally.js";
import { POST_REVIEW_CASES } from "./rule-cases/post-review.js";
import { RESOURCE_CASES } from "./rule-cases/resources.js";
import { SCHEMA_CASES } from "./rule-cases/schema.js";
import { type Case, ROOT } from "./rule-cases/support.js";
import { VISIT_LIMIT_CASES } from "./rule-cases/visit-limit.js";
import { UI_CASES } from "./rule-cases/ui.js";
import { XOFS_CASES } from "./rule-cases/xofs.js";

const cases: Case[] = [
  ...FILE_CASES,
  ...SCHEMA_CASES,
  ...XOFS_CASES,
  ...UI_CASES,
  ...VISIT_LIMIT_CASES,
  ...CHECKPOINT_CASES,
  ...COMMAND_CASES,
  ...EDGE_GATE_CASES,
  ...DELIVER_CASES,
  ...POST_REVIEW_CASES,
  ...FINALLY_CASES,
  ...COMPONENT_CASES,
  ...FACTORY_CASES,
  ...RESOURCE_CASES,
  ...AUTONOMY_CASES,
];

function key([code, file]: [string, string]): string {
  return `${code} @ ${file}`;
}

/**
 * Copies still on disk. A case removes its own as its last step, so the cleanup of a few hundred
 * copies is not one hook that can time out; this removes the copies of the cases that failed.
 */
const created = new Set<Fixture>();
afterAll(() => created.forEach((f) => f.cleanup()));

describe("validateFactory fixture cases", () => {
  for (const c of cases) {
    it.skipIf(c.skip === true)(c.name, async () => {
      const fixture = Fixture.copy(c.base);
      created.add(fixture);
      c.mutate?.(fixture);
      const { diagnostics } = await validateFactory(
        fixture.root,
        c.options?.(fixture) ?? {},
      );
      const actual = [
        ...new Set(diagnostics.map((d) => key([d.code, d.file ?? ROOT]))),
      ].toSorted();
      expect(actual, JSON.stringify(diagnostics, null, 2)).toEqual(
        [...new Set(c.expect.map(key))].toSorted(),
      );
      if (c.warningsOnly)
        expect(diagnostics.every((d) => d.severity === "warning")).toBe(true);
      for (const d of diagnostics) {
        expect(d.file ?? "").not.toMatch(/^\/|^[A-Za-z]:|\\/);
        expect(d.message).not.toContain(fixture.root);
        expect(d.message).not.toContain(dirname(fixture.root));
      }
      fixture.cleanup();
      created.delete(fixture);
    });
  }
});

// ----- graph rules that inline factories cannot reach (the schema rejects them first) -----

async function effectiveOf(base: Base): Promise<EffectiveFactory> {
  const fixture = Fixture.copy(base);
  created.add(fixture);
  const { effective, diagnostics } = await validateFactory(fixture.root);
  expect(diagnostics).toEqual([]);
  if (!effective) throw new Error("no effective factory");
  return effective;
}

function rename(stages: Record<string, Stage>, from: string, to: string): void {
  const stage = stages[from]!;
  delete stages[from];
  stages[to] = { ...stage, name: to };
}

interface GraphCase {
  name: string;
  mutate: (e: EffectiveFactory) => void;
  expect: Code[];
}

const graphCases: GraphCase[] = [
  {
    name: "expanded stage named end",
    mutate: (e) => rename(e.blueprint!.root.stages, "hotfix", "end"),
    expect: ["blueprint/invalid-stage-name"],
  },
  {
    name: "expanded stage name with a slash",
    mutate: (e) => rename(e.blueprint!.root.stages, "hotfix", "a/b"),
    expect: ["blueprint/invalid-stage-name"],
  },
  {
    name: "expanded stage name empty",
    mutate: (e) => rename(e.blueprint!.root.stages, "hotfix", ""),
    expect: ["blueprint/invalid-stage-name"],
  },
  {
    name: "no effective workers",
    mutate: (e) => void (e.workers = {}),
    expect: ["workers/none", "blueprint/unknown-worker"],
  },
];

describe("checkEffective on expanded graphs", () => {
  for (const c of graphCases) {
    it(c.name, async () => {
      const effective = await effectiveOf("full");
      c.mutate(effective);
      const codes = [
        ...new Set(checkEffective(effective).map((d) => d.code)),
      ].toSorted();
      expect(codes).toEqual(c.expect.toSorted());
    });
  }
});

describe("rule coverage", () => {
  it("every registered diagnostic code has at least one invalid case", () => {
    const covered = new Set<string>([
      ...cases.flatMap((c) => c.expect.map(([code]) => code)),
      ...graphCases.flatMap((c) => c.expect),
    ]);
    const missing = Object.keys(CODES).filter((code) => !covered.has(code));
    expect(missing).toEqual([]);
  });

  it("cases only expect registered codes", () => {
    const unknown = cases
      .flatMap((c) => c.expect.map(([code]) => code))
      .filter((code) => !(code in CODES));
    expect(unknown).toEqual([]);
  });
});
