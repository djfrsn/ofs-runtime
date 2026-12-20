import { existsSync, readdirSync, readFileSync } from "node:fs";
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

/** The documents of `docs/`, by file name. */
const DOCS = new URL("../docs/", import.meta.url);
const documents = new Map(
  readdirSync(DOCS)
    .filter((name) => name.endsWith(".md"))
    .map((name) => [name, readFileSync(new URL(name, DOCS), "utf8")] as const),
);

/** The anchor GitHub gives a heading: lower case, punctuation dropped, a hyphen for each space. */
function anchorOf(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** The anchors of a document's headings, outside fenced blocks. */
function anchorsOf(text: string): Set<string> {
  const anchors = new Set<string>();
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = fenced ? undefined : /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    if (heading !== undefined) anchors.add(anchorOf(heading));
  }
  return anchors;
}

/** Every link of a document to a document of `docs/` or to a heading of its own. */
function linksOf(text: string): Array<{ file: string; anchor: string }> {
  // A link written inside a code span or a fenced block is an example, not a link.
  const prose = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  return [...prose.matchAll(/\]\(([^)\s:]*?)(?:#([^)\s]*))?\)/g)]
    .map((m) => ({ file: m[1] ?? "", anchor: m[2] ?? "" }))
    .filter((link) => !link.file.includes("/"))
    .filter((link) => link.file !== "" || link.anchor !== "");
}

/**
 * A merge once took every `#` out of two documents: no heading was left, and every link to a
 * section read `execution.mdrunning-a-command-again-later`. Nothing failed.
 */
describe("the documents of docs/", () => {
  it("each open with their title", () => {
    for (const [name, text] of documents)
      expect(text.startsWith("# "), name).toBe(true);
  });

  it("link only to documents and headings that exist", () => {
    const broken: string[] = [];
    for (const [name, text] of documents)
      for (const { file, anchor } of linksOf(text)) {
        const target = documents.get(file === "" ? name : file);
        if (file !== "" && !file.endsWith(".md")) {
          if (!existsSync(new URL(file, DOCS))) broken.push(`${name}: ${file}`);
        } else if (target === undefined) broken.push(`${name}: ${file}`);
        else if (anchor !== "" && !anchorsOf(target).has(anchor))
          broken.push(`${name}: ${file}#${anchor}`);
      }
    expect(broken).toEqual([]);
  });
});
