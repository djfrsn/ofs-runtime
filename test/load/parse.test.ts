import { chmodSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { loadFactory, validateFactory } from "../../src/load/index.js";
import { parseMarkdownWithFrontmatter } from "../../src/load/frontmatter.js";
import {
  entryKind,
  listEntries,
  normaliseNewlines,
} from "../../src/load/fs.js";
import { parseYamlMapping } from "../../src/load/yaml.js";
import type { Diagnostic } from "../../src/model/types.js";
import { Fixture } from "../helpers/fixture.js";

const created: Fixture[] = [];
afterAll(() => created.forEach((f) => f.cleanup()));

describe("frontmatter (§3)", () => {
  it("splits frontmatter and raw body", () => {
    const d: Diagnostic[] = [];
    const doc = parseMarkdownWithFrontmatter(
      "---\na: 1\n---\n# Title\n\n---\nmore\n",
      "w.md",
      d,
    );
    expect(d).toEqual([]);
    expect(doc).toEqual({ data: { a: 1 }, body: "# Title\n\n---\nmore\n" });
  });

  it("treats empty frontmatter as {} and allows an empty body", () => {
    const d: Diagnostic[] = [];
    expect(parseMarkdownWithFrontmatter("---\n---", "w.md", d)).toEqual({
      data: {},
      body: "",
    });
    expect(
      parseMarkdownWithFrontmatter(
        "---\n# only a comment\n---\nbody",
        "w.md",
        d,
      ),
    ).toEqual({ data: {}, body: "body" });
    expect(d).toEqual([]);
  });

  it("reports YAML errors with the line number in the file", () => {
    const d: Diagnostic[] = [];
    parseMarkdownWithFrontmatter("---\na: 1\na: 2\n---\n", "w.md", d);
    expect(d).toHaveLength(1);
    expect(d[0]!.code).toBe("yaml/duplicate-key");
    expect(d[0]!.message).toContain("line 3");
  });

  it("normalises CRLF and CR to LF", () => {
    expect(normaliseNewlines("a\r\nb\rc\n")).toBe("a\nb\nc\n");
  });
});

describe("YAML documents (§3)", () => {
  it("parses one mapping and rejects others", () => {
    const d: Diagnostic[] = [];
    expect(
      parseYamlMapping(
        "a: [1, 2]\n",
        { file: "f.yaml", emptyIsObject: false },
        d,
      ),
    ).toEqual({ a: [1, 2] });
    expect(
      parseYamlMapping("", { file: "f.yaml", emptyIsObject: false }, d),
    ).toBeUndefined();
    expect(
      parseYamlMapping("42\n", { file: "f.yaml", emptyIsObject: false }, d),
    ).toBeUndefined();
    expect(d.map((x) => x.code)).toEqual([
      "yaml/not-mapping",
      "yaml/not-mapping",
    ]);
  });

  it("keeps YAML 1.2 semantics (yes/no and dates stay strings)", () => {
    const d: Diagnostic[] = [];
    expect(
      parseYamlMapping(
        "a: yes\nb: 2024-01-01\n",
        { file: "f.yaml", emptyIsObject: false },
        d,
      ),
    ).toEqual({ a: "yes", b: "2024-01-01" });
  });

  it("gives a text that is read again as it is written, whatever was done to the first mapping", () => {
    for (let i = 0; i < 3; i++) {
      const value = parseYamlMapping(
        "again: {list: [1]}\n",
        { file: "f.yaml", emptyIsObject: false },
        [],
      );
      expect(value).toEqual({ again: { list: [1] } });
      Object.assign(value ?? {}, { again: "changed" });
    }
  });

  it("names the file and the line of a finding each time the text is read", () => {
    for (const text of ["a: 1\na: 2\n", "a: !odd 1\n"]) {
      const found = ["one.yaml", "two.yaml"].map((file, i) => {
        const d: Diagnostic[] = [];
        parseYamlMapping(
          text,
          { file, emptyIsObject: false, lineOffset: i },
          d,
        );
        return d.map((x) => [x.file, / \(line \d+/.exec(x.message)?.[0]]);
      });
      const line = text.split("\n").length - 1;
      expect(found).toEqual([
        [["one.yaml", ` (line ${line}`]],
        [["two.yaml", ` (line ${line + 1}`]],
      ]);
    }
  });
});

describe("loadFactory", () => {
  it("derives identity from paths and collects skills", async () => {
    const fixture = Fixture.copy("full");
    created.push(fixture);
    const { loaded, diagnostics } = await loadFactory(fixture.root);
    expect(diagnostics).toEqual([]);
    expect(Object.keys(loaded!.workers).toSorted()).toEqual([
      "foreman",
      "implementer",
      "reviewer",
    ]);
    expect(Object.keys(loaded!.runners).toSorted()).toEqual([
      "linux-small",
      "mac-large",
      "windows",
    ]);
    expect(Object.keys(loaded!.webhooks).toSorted()).toEqual([
      "alerts",
      "simple",
    ]);
    expect(Object.keys(loaded!.scorers).toSorted()).toEqual([
      "code-quality",
      "review-depth",
      "task-outcome",
    ]);
    expect(Object.keys(loaded!.benchmarks["core"]!.tasks).toSorted()).toEqual([
      "first",
      "second",
    ]);
    expect(loaded!.workers["implementer"]!.file).toBe(
      "workers/implementer/worker.md",
    );
    expect(loaded!.skillFiles).toEqual([
      "skills/release-notes/SKILL.md",
      "workers/implementer/skills/testing/SKILL.md",
    ]);
  });

  it("normalises line endings in bodies and strips a byte-order mark", async () => {
    const fixture = Fixture.copy("minimal");
    created.push(fixture);
    fixture.write(
      "workers/foreman/worker.md",
      "﻿---\r\nworkerRole: foreman\r\n---\r\nLine one\r\nLine two\rEnd\r\n",
    );
    const { loaded, diagnostics } = await loadFactory(fixture.root);
    expect(diagnostics).toEqual([]);
    expect(loaded!.workers["foreman"]!.body).toBe("Line one\nLine two\nEnd\n");
  });

  it("returns no LoadedFactory without factory.yaml but still reads the rest", async () => {
    const fixture = Fixture.copy("minimal");
    created.push(fixture);
    fixture.remove("factory.yaml");
    const result = await validateFactory(fixture.root);
    expect(result.loaded).toBeUndefined();
    expect(result.effective).toBeUndefined();
    expect(result.diagnostics.map((d) => d.code)).toEqual([
      "layout/missing-factory",
    ]);
  });

  it("never throws for a missing directory", async () => {
    const fixture = Fixture.copy("minimal");
    created.push(fixture);
    const result = await validateFactory(fixture.path("does-not-exist"));
    expect(result.diagnostics.map((d) => d.code)).toEqual([
      "layout/missing-factory",
    ]);
  });

  it("reports every problem of a document, sorted deterministically", async () => {
    const fixture = Fixture.copy("full");
    created.push(fixture);
    fixture
      .set("workers/reviewer/worker.md", ["colour"], "blue")
      .set("workers/reviewer/worker.md", ["workerRole"], "boss");
    const { diagnostics } = await validateFactory(fixture.root);
    expect(diagnostics.map((d) => [d.code, d.pointer])).toEqual([
      ["schema/unknown-property", "/colour"],
      ["schema/enum", "/workerRole"],
    ]);
  });
});

describe("factory directory entries", () => {
  it("preserves child lookup results when a directory is readable but not searchable", () => {
    const fixture = Fixture.copy("minimal");
    created.push(fixture);
    fixture.write("entries/worker.md", "worker");
    const dir = fixture.path("entries");
    const diagnostics: Diagnostic[] = [];
    try {
      chmodSync(dir, 0o400);
      // Privileged users and Windows may still be able to look up the child.
      expect(listEntries(fixture.root, "entries", diagnostics)).toEqual([
        {
          name: "worker.md",
          kind: entryKind(fixture.root, "entries/worker.md"),
        },
      ]);
      expect(diagnostics).toEqual([]);
    } finally {
      chmodSync(dir, 0o700);
    }
  });
});
