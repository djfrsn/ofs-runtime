/** What `guarantees/` may import, and that docs/guarantees.md describes what the checker takes. */
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FOLDER = join(ROOT, "guarantees");
const KINDS = ["budget", "ratchet", "replay", "stress"];

describe("the folder guarantees/", () => {
  it("imports only itself, Node's own modules and the YAML reader", () => {
    const sources = readdirSync(FOLDER).filter((name) => name.endsWith(".mjs"));
    expect(sources).toContain("check.mjs");
    for (const name of sources) {
      const text = readFileSync(join(FOLDER, name), "utf8");
      const imported = [
        ...text.matchAll(/\b(?:from|import|import\(|require\()\s*"([^"]+)"/g),
      ].map((match) => match[1]);
      for (const from of imported)
        expect(from, name).toMatch(/^(node:[a-z_/]+|yaml|\.\/[a-z-]+\.mjs)$/);
    }
  });
});

describe("docs/guarantees.md", () => {
  const doc = readFileSync(join(ROOT, "docs", "guarantees.md"), "utf8");

  it("shows a file the checker accepts, with one of each kind", () => {
    const shown =
      /```yaml\n(version: 1\n[\s\S]*?)```/.exec(
        doc.replaceAll("\r\n", "\n"),
      )?.[1] ?? "";
    for (const kind of KINDS) expect(shown).toContain(`kind: ${kind}`);
    const dir = mkdtempSync(join(tmpdir(), "guarantees-doc-"));
    try {
      const file = join(dir, "guarantees.yaml");
      writeFileSync(file, shown);
      // Nothing is run: a kind that is not one is refused after the file was read as valid.
      const { stderr } = spawnSync(
        process.execPath,
        [join(FOLDER, "check.mjs"), "--file", file, "--kind", "wish"],
        { encoding: "utf8" },
      );
      expect(stderr).toBe(`"wish" is not a kind (${KINDS.join(", ")})\n`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("names every flag, exit code and field of a finding, and what is not built", () => {
    const flags = ["--file", "--only", "--kind", "--json", "--update-pins"];
    // The fields that check.test.ts holds every finding to.
    const fields =
      "id kind status says measured limit pin unit message command seconds";
    for (const word of [...flags, ...fields.split(" ")])
      expect(doc, word).toContain(`\`${word}\``);
    for (const code of [0, 1, 2]) expect(doc).toContain(`| ${code} |`);
    expect(doc).toContain("## Not built");
  });
});
