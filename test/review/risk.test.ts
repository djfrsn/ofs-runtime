// @module-tag protection
/** Risk tiers: globs, rules, the declared tier, and a model that may raise the tier but never lower it. */
import { describe, expect, it } from "vitest";
import { matchesGlob } from "../../src/review/glob.js";
import {
  computeRisk,
  riskConfig,
  type DiffStats,
  type RiskConfig,
} from "../../src/review/risk.js";

const config: RiskConfig = riskConfig({
  ext: {
    "x-ofs": {
      risk: {
        default: "low",
        rules: [
          { tier: "high", paths: ["migrations/**", "src/api/**"] },
          { tier: "medium", minDiffLines: 50 },
          { tier: "medium", testFilesChanged: true },
        ],
        testFiles: ["**/*.test.*", "test/**"],
      },
    },
  },
});

const diff = (...files: Array<[string, number, number?]>): DiffStats => ({
  available: true,
  files: files.map(([path, added, removed]) => ({
    path,
    added,
    removed: removed ?? 0,
  })),
});

describe("globs", () => {
  it("matches like .gitignore: names at any depth, paths from the root", () => {
    expect(matchesGlob("migrations/001.sql", "migrations/**")).toBe(true);
    expect(matchesGlob("db/migrations/001.sql", "migrations/**")).toBe(false);
    expect(matchesGlob("src/a.test.ts", "*.test.*")).toBe(true);
    expect(matchesGlob("a.test.ts", "**/*.test.*")).toBe(true);
    expect(matchesGlob("src/deep/a.test.ts", "**/*.test.*")).toBe(true);
    expect(matchesGlob("src/a.ts", "**/*.test.*")).toBe(false);
    expect(matchesGlob("src/api/v1/users.ts", "src/api/*.ts")).toBe(false);
    expect(matchesGlob("src/api/users.ts", "src/api/*.{ts,js}")).toBe(true);
    expect(matchesGlob("src/x.ts", "src/?.ts")).toBe(true);
    expect(matchesGlob("a+b.txt", "a+b.txt")).toBe(true);
  });
});

describe("risk tiers", () => {
  it("uses the default when no rule matches", () => {
    const r = computeRisk({
      config,
      diff: diff(["src/util.js", 3]),
      model: [],
    });
    expect(r).toMatchObject({
      tier: "low",
      mechanicalTier: "low",
      declaredTier: null,
      modelTier: null,
    });
    expect(r.reasons).toEqual(["no rule matched: the factory default is low"]);
  });

  it("takes the highest matching tier, from paths, diff size and test files", () => {
    expect(
      computeRisk({ config, diff: diff(["src/api/users.ts", 2]), model: [] })
        .tier,
    ).toBe("high");
    expect(
      computeRisk({ config, diff: diff(["src/a.js", 30, 20]), model: [] }).tier,
    ).toBe("medium");
    expect(
      computeRisk({ config, diff: diff(["src/a.js", 30, 19]), model: [] }).tier,
    ).toBe("low");
    const tests = computeRisk({
      config,
      diff: diff(["src/a.js", 1], ["src/a.test.js", 1]),
      model: [],
    });
    expect(tests.tier).toBe("medium");
    expect(tests.reasons).toEqual([
      "rule 3 (medium) matched: test files changed (src/a.test.js)",
    ]);
    const all = computeRisk({
      config,
      diff: diff(["migrations/1.sql", 60], ["test/x.js", 1]),
      model: [],
    });
    expect(all).toMatchObject({ tier: "high", mechanicalTier: "high" });
    expect(all.reasons).toHaveLength(3);
  });

  it("requires every condition of a rule", () => {
    const both = riskConfig({
      ext: {
        "x-ofs": {
          risk: {
            default: "low",
            rules: [
              { tier: "high", paths: ["src/**"], testFilesChanged: false },
            ],
          },
        },
      },
    });
    expect(
      computeRisk({ config: both, diff: diff(["src/a.js", 1]), model: [] })
        .tier,
    ).toBe("high");
    expect(
      computeRisk({
        config: both,
        diff: diff(["src/a.js", 1], ["src/a.test.js", 1]),
        model: [],
      }).tier,
    ).toBe("low");
  });
});

describe("risk tiers", () => {
  it("a declared tier raises the mechanical tier, never lowers it", () => {
    expect(
      computeRisk({
        config,
        diff: diff(["a.js", 1]),
        declared: "high",
        model: [],
      }),
    ).toMatchObject({
      tier: "high",
      mechanicalTier: "low",
      declaredTier: "high",
    });
    expect(
      computeRisk({
        config,
        diff: diff(["src/api/a.js", 1]),
        declared: "low",
        model: [],
      }),
    ).toMatchObject({ tier: "high", declaredTier: "low" });
  });

  it("a model may raise the tier: applied", () => {
    const r = computeRisk({
      config,
      diff: diff(["a.js", 1]),
      model: [{ stage: "triage", value: "high" }],
    });
    expect(r).toMatchObject({
      tier: "high",
      mechanicalTier: "low",
      modelTier: "high",
    });
    expect(r.reasons).toContain(
      "model tier high from stage triage raises the tier from low",
    );
  });

  it("a model may never lower the tier: ignored and recorded", () => {
    const r = computeRisk({
      config,
      diff: diff(["src/api/a.js", 1]),
      model: [{ stage: "triage", value: "low" }],
    });
    expect(r).toMatchObject({
      tier: "high",
      mechanicalTier: "high",
      modelTier: "low",
    });
    expect(r.reasons).toContain(
      "model tier low from stage triage is lower than the mechanical tier high: ignored (a model may raise the tier, never lower it)",
    );
  });

  it("ignores a model value that is not a tier, and says so", () => {
    const r = computeRisk({
      config,
      diff: diff(["a.js", 1]),
      model: [{ stage: "triage", value: "critical" }],
    });
    expect(r.tier).toBe("low");
    expect(r.reasons).toContain(
      'model tier "critical" from stage triage is not low, medium or high: ignored',
    );
  });

  it("says when there is no diff to apply the rules to", () => {
    const r = computeRisk({
      config,
      diff: { available: false, files: [] },
      model: [],
    });
    expect(r.reasons[0]).toMatch(/no git diff is available/);
  });

  it("defaults: medium (a review stage reviews unless the factory says low), no rules, the common test file globs", () => {
    expect(
      riskConfig({ ext: { "x-ofs": { risk: { default: "low" } } } }).default,
    ).toBe("low");
    expect(riskConfig({ ext: {} })).toEqual({
      default: "medium",
      rules: [],
      testFiles: [
        "*.test.*",
        "*.spec.*",
        "test/**",
        "tests/**",
        "**/__tests__/**",
      ],
    });
  });
});
