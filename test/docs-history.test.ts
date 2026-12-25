/**
 * What is over is in `docs/history/`, and whoever follows a link or a comment still arrives: the
 * index names every file, the links and the sections named in comments exist, and the headings
 * that CLAUDE.md sends a person to are there.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) =>
  readFileSync(join(ROOT, file), "utf8").replaceAll("\r\n", "\n");
const list = (folder: string, name: RegExp) =>
  readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
    .map((file) => `${folder}/${file.replaceAll("\\", "/")}`)
    .filter((file) => name.test(file) && !file.includes("/node_modules/"));

/** Where a person or an agent starts. */
const STARTS = ["README.md", "CONTRIBUTING.md", "CLAUDE.md"];
const history = list("docs/history", /\.md$/);

/** The headings of a document outside its code blocks, as they are written. */
const headingsOf = (text: string) =>
  [
    ...text.replace(/^\s*```[\s\S]*?^\s*```/gm, "").matchAll(/^#{1,6} (.*)$/gm),
  ].map(([, heading = ""]) => heading.trim());

/** The anchor GitHub gives a heading. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/** The links of a document to files of the repository, as paths from its root. */
function linksOf(page: string): Array<{ file: string; anchor: string }> {
  const prose = read(page)
    .replace(/^\s*```[\s\S]*?^\s*```/gm, "")
    // The words of a link may be code; a link inside a code span is an example.
    .replace(/`[^`\n]*`/g, "");
  return [...prose.matchAll(/\]\(([^)\s:#]*)(?:#([^)\s]*))?\)/g)].map(
    ([, path = "", anchor = ""]) => ({
      file:
        path === ""
          ? page
          : posix.normalize(posix.join(posix.dirname(page), path)),
      anchor,
    }),
  );
}

describe("docs/history/", () => {
  it("has an index that names each file, and each file says that it is history", () => {
    const files = history.filter((file) => !file.endsWith("/README.md"));
    expect(files.length).toBeGreaterThan(0);
    const index = linksOf("docs/history/README.md").map(({ file }) => file);
    expect(files.filter((file) => !index.includes(file))).toEqual([]);
    expect(
      files.filter((file) => !/^# .+\n\n> \*\*History\.\*\* /.test(read(file))),
    ).toEqual([]);
  });

  it("is reached from README.md, and so is every document that led nowhere before", () => {
    const seen = new Set<string>();
    const queue = [...STARTS];
    for (let page = queue.pop(); page !== undefined; page = queue.pop()) {
      if (seen.has(page)) continue;
      seen.add(page);
      queue.push(
        ...linksOf(page)
          .map(({ file }) => file)
          .filter(
            (file) => file.endsWith(".md") && existsSync(join(ROOT, file)),
          ),
      );
    }
    const wanted = ["HUMANS.md", ...list("docs/ui", /\.md$/), ...history];
    expect(wanted.filter((file) => !seen.has(file))).toEqual([]);
  });
});

describe("a mention of a document", () => {
  const pages = [
    ...STARTS,
    "HUMANS.md",
    ...list("docs", /\.md$/).filter((file) => !file.includes("/decisions")),
  ];

  it("leads, as a link, to a file and a section that are there", () => {
    const known = new Map<string, Set<string>>();
    const anchorsOf = (file: string) => {
      const anchors =
        known.get(file) ?? new Set(headingsOf(read(file)).map(anchorOf));
      known.set(file, anchors);
      return anchors;
    };
    const broken = pages.flatMap((page) =>
      linksOf(page)
        .filter(({ file, anchor }) => {
          const at = join(ROOT, file);
          if (!existsSync(at)) return true;
          if (
            anchor === "" ||
            !file.endsWith(".md") ||
            statSync(at).isDirectory()
          )
            return false;
          return !anchorsOf(file).has(anchor);
        })
        .map(({ file, anchor }) => `${page}: ${file}#${anchor}`),
    );
    expect(broken).toEqual([]);
  });

  it("leads, in a comment, to a document that is there and is not the note a plan left behind", () => {
    const sources = ["src", "test", "app/src", "factory", "scripts", "quality"]
      .flatMap((folder) => list(folder, /\.(?:tsx?|mjs|ya?ml|md)$/))
      .filter((file) => file !== "test/docs-history.test.ts");
    const wrong = sources.flatMap((source) =>
      [...read(source).matchAll(/(?<![\w/.-])docs\/[\w/.-]+\.md\b/g)]
        .map(([file]) => file)
        .filter(
          (file) =>
            file === "docs/design/ui-transition.md" ||
            (/^docs\/(?:design|history)\//.test(file) &&
              !existsSync(join(ROOT, file))),
        )
        .map((file) => `${source}: ${file}`),
    );
    expect(wrong).toEqual([]);
  });
});

describe("what stays where people are sent", () => {
  it("docs/dogfood.md has the two sections that CLAUDE.md names", () => {
    const headings = headingsOf(read("docs/dogfood.md"));
    for (const heading of [
      "How many tasks at once",
      "Failed tasks: cause and fix",
    ]) {
      expect(read("CLAUDE.md"), heading).toContain(`"${heading}"`);
      expect(headings).toContain(heading);
    }
  });

  it("docs/roadmap.md still names what the released plans named and nobody built", () => {
    const roadmap = read("docs/roadmap.md");
    for (const unbuilt of [
      "that a task has finished",
      "**D2. A task that failed with good work on its branch**",
      "`--interrupt`",
      "Taking a message back",
      '"status": "blocked"',
      "`task.reopened`",
      "`mode: enforce`",
      "**A force push**",
      "**A task whose change spans several repositories**",
      "**A factory that only reviews pull requests**",
    ])
      expect(roadmap, unbuilt).toContain(unbuilt);
  });
});
