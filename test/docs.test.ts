import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CODES } from "../src/load/codes.js";

const doc = readFileSync(
  new URL("../docs/validation.md", import.meta.url),
  "utf8",
);

describe("docs/validation.md", () => {
  it("has one row per registered code with its severity, section and enforcer", () => {
    for (const [code, info] of Object.entries(CODES)) {
      const by = `${info.by}${"postExpansion" in info && info.postExpansion ? " (post-expansion)" : ""}`;
      expect(doc, code).toContain(
        `| \`${code}\` | ${info.severity} | ${info.section} | ${by} |`,
      );
    }
  });

  it("lists no code that is not registered", () => {
    const rows = [...doc.matchAll(/^\| `([a-z0-9-]+\/[a-z0-9-]+)` \|/gm)].map(
      (m) => m[1],
    );
    expect(
      rows.filter((code) => code !== undefined && !(code in CODES)),
    ).toEqual([]);
  });

  it("holds no machine-specific paths", () => {
    expect(doc).not.toMatch(/\/Users\/|\/home\/|[A-Z]:\\/);
  });
});
