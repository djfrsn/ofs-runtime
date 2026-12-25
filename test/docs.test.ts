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

/** The modules of `src/exec/events/` that a section of `docs/events.md` links to. */
const named = (section: string) =>
  [...section.matchAll(/\]\(\.\.\/src\/exec\/events\/([a-z]+\.ts)\)/g)].map(
    ([, module]) => module,
  );

/** So that two changes that add an event to different areas write in different places. */
describe("docs/events.md", () => {
  const EVENTS = new URL("../src/exec/events/", import.meta.url);
  const sections = (documents.get("events.md") ?? "").split(/^#{2,4} /m);

  it("describes each event of an area in a section that names the area's module, and no other", () => {
    for (const module of readdirSync(EVENTS)) {
      const own = sections.filter((section) => named(section).includes(module));
      expect(own.map(named), module).toEqual(own.map(() => [module]));
      const text = readFileSync(new URL(module, EVENTS), "utf8");
      // The keys of the module's map; `error` has no dot, so its key has no quotes.
      const [, map = ""] = /PayloadMap \{\n(.*?)^\}/ms.exec(text) ?? [];
      const types = [...map.matchAll(/^ {2}"?([a-z_.]+)"?: /gm)];
      expect(types.length, module).toBeGreaterThan(0);
      const missing = types
        .map(([, type]) => type)
        .filter((type) => !own.join("").includes(`\n| \`${type}\` | `));
      expect(missing, `${module}, in its section`).toEqual([]);
    }
  });
});

/** The documents a reader is sent through, outside `docs/decisions/`, whose rows are read in `docs/`. */
describe("a link to a file of the repository", () => {
  const ROOT = new URL("../", import.meta.url);
  const pages = [
    "README.md",
    "CONTRIBUTING.md",
    "bombadil/README.md",
    ...["docs/", "docs/design/", "docs/ui/"].flatMap((folder) =>
      readdirSync(new URL(folder, ROOT))
        .filter((name) => name.endsWith(".md"))
        .map((name) => folder + name),
    ),
  ];

  it("leads to one that is there", () => {
    const broken = pages.flatMap((page) => {
      const at = new URL(page, ROOT);
      const prose = readFileSync(at, "utf8")
        .replace(/```[\s\S]*?```/g, "")
        .replace(/`[^`\n]*`/g, "");
      return [...prose.matchAll(/\]\(([^)\s:#]+)(?:#[^)\s]*)?\)/g)]
        .map(([, file = ""]) => file)
        .filter((file) => !existsSync(new URL(file, at)))
        .map((file) => `${page}: ${file}`);
    });
    expect(broken).toEqual([]);
  });
});

/**
 * A page of the new control room has a document of its own, so that two branches which each build
 * a page do not meet in `ui.md`. The list above does not read a folder, so these are held here.
 */
describe("the documents of docs/ui/", () => {
  const UI = new URL("ui/", DOCS);
  const pages = new Map(
    readdirSync(UI)
      .filter((name) => name.endsWith(".md"))
      .map((name) => [name, readFileSync(new URL(name, UI), "utf8")] as const),
  );
  const folders = readdirSync(new URL("../app/src/pages/", import.meta.url), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => `${name}.md`);

  it("there is one for each page that is built, named after the page's folder, and no other", () => {
    expect(folders.length).toBeGreaterThan(0);
    expect([...pages.keys()].toSorted()).toEqual(folders.toSorted());
    for (const [name, text] of pages)
      expect(text.startsWith("# "), name).toBe(true);
  });

  it("link only to documents and headings that exist", () => {
    const broken: string[] = [];
    for (const [name, text] of pages) {
      const prose = text
        .replace(/```[\s\S]*?```/g, "")
        .replace(/`[^`\n]*`/g, "");
      for (const [, file = "", anchor = ""] of prose.matchAll(
        /\]\(([^)\s:#]*)(?:#([^)\s]*))?\)/g,
      )) {
        // One of these, one of `docs/`, or a file of the repository.
        const target =
          file === ""
            ? text
            : file.startsWith("../") && !file.slice(3).includes("/")
              ? documents.get(file.slice(3))
              : pages.get(file);
        if (!file.endsWith(".md") && file !== "") {
          if (!existsSync(new URL(file, UI))) broken.push(`${name}: ${file}`);
        } else if (target === undefined) broken.push(`${name}: ${file}`);
        else if (anchor !== "" && !anchorsOf(target).has(anchor))
          broken.push(`${name}: ${file}#${anchor}`);
      }
    }
    expect(broken).toEqual([]);
  });
});
