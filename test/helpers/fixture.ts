/**
 * Temporary copies of fixture factories with named mutations.
 * Every copy lives under `os.tmpdir()` and is removed by `cleanup()`, or used again (`FixturePool`).
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";

export type Base = "full" | "minimal" | "sample";

const BASES = {
  full: fileURLToPath(new URL("../fixtures/full", import.meta.url)),
  minimal: fileURLToPath(new URL("../fixtures/minimal", import.meta.url)),
  sample: fileURLToPath(
    new URL("../../examples/sample-factory", import.meta.url),
  ),
} satisfies Record<Base, string>;

export type YamlPath = (string | number)[];

const FRONTMATTER = /^---\n([\s\S]*?)---\n([\s\S]*)$/;

/** Every file of a folder with its text, in one string to compare. */
function contents(dir: string): string {
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  return JSON.stringify(
    entries
      .map((entry) => {
        const file = join(entry.parentPath, entry.name);
        const text = entry.isFile() ? readFileSync(file, "latin1") : null;
        return [relative(dir, file), entry.isDirectory(), text];
      })
      .toSorted(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
  );
}

const known = new Map<Base, string>();

/** The same of a base, which no test changes. */
function baseContents(base: Base): string {
  const text = known.get(base) ?? contents(BASES[base]);
  known.set(base, text);
  return text;
}

export class Fixture {
  readonly root: string;
  readonly base: Base;
  /** Every path a test was given, so all it may have changed. */
  private readonly given = new Set<string>();

  private constructor(root: string, base: Base) {
    this.root = root;
    this.base = base;
  }

  static copy(base: Base): Fixture {
    const holder = mkdtempSync(join(tmpdir(), "ofs-m1-"));
    const root = join(holder, "factory");
    cpSync(BASES[base], root, { recursive: true });
    return new Fixture(root, base);
  }

  path(rel: string): string {
    this.given.add(posix.normalize(rel));
    return join(this.root, ...rel.split("/"));
  }

  read(rel: string): string {
    return readFileSync(this.path(rel), "utf8");
  }

  write(rel: string, content: string | Uint8Array): this {
    mkdirSync(dirname(this.path(rel)), { recursive: true });
    writeFileSync(this.path(rel), content);
    return this;
  }

  remove(rel: string): this {
    rmSync(this.path(rel), { recursive: true, force: true });
    return this;
  }

  mkdir(rel: string): this {
    mkdirSync(this.path(rel), { recursive: true });
    return this;
  }

  /** Creates a symlink at `rel` pointing to `target` (relative to the link's directory). */
  symlink(target: string, rel: string, type: "file" | "dir" = "file"): this {
    mkdirSync(dirname(this.path(rel)), { recursive: true });
    symlinkSync(target, this.path(rel), type);
    return this;
  }

  private editYaml(
    rel: string,
    edit: (doc: ReturnType<typeof parseDocument>) => void,
  ): this {
    const text = this.read(rel);
    if (rel.endsWith(".md")) {
      const match = FRONTMATTER.exec(text);
      if (!match) throw new Error(`${rel} has no frontmatter`);
      const doc = parseDocument(match[1] ?? "");
      edit(doc);
      return this.write(rel, `---\n${String(doc)}---\n${match[2] ?? ""}`);
    }
    const doc = parseDocument(text);
    edit(doc);
    return this.write(rel, String(doc));
  }

  /** Sets a value in a YAML file or a Markdown file's frontmatter. */
  set(rel: string, path: YamlPath, value: unknown): this {
    return this.editYaml(rel, (doc) => doc.setIn(path, value));
  }

  /** Deletes a value in a YAML file or a Markdown file's frontmatter. */
  del(rel: string, path: YamlPath): this {
    return this.editYaml(rel, (doc) => void doc.deleteIn(path));
  }

  /** Replaces the Markdown body of a frontmatter file. */
  body(rel: string, body: string): this {
    const match = FRONTMATTER.exec(this.read(rel));
    if (!match) throw new Error(`${rel} has no frontmatter`);
    return this.write(rel, `---\n${match[1] ?? ""}---\n${body}`);
  }

  /** Puts back what the paths given so far hold in the base, and removes what the base has not. */
  restore(): void {
    // The folders first, so a file in one that was removed finds its folder again.
    for (const rel of [...this.given].toSorted()) {
      const parts = rel.split("/");
      // The first part of the path the base has not: everything below it is the test's.
      const own = parts.findIndex(
        (_, i) =>
          parts[i] !== ".." &&
          (parts[0] === ".." ||
            !existsSync(join(BASES[this.base], ...parts.slice(0, i + 1)))),
      );
      const changed = own === -1 ? parts : parts.slice(0, own + 1);
      const target = join(this.root, ...changed);
      rmSync(target, { recursive: true, force: true });
      if (own === -1)
        cpSync(join(BASES[this.base], ...parts), target, { recursive: true });
    }
    this.given.clear();
  }

  /** Throws when the copy, put back, is not as the base is. Reads every file, so not for each case. */
  checkRestored(): void {
    if (
      contents(this.root) !== baseContents(this.base) ||
      readdirSync(dirname(this.root)).length !== 1
    )
      throw new Error(
        `a test changed ${this.root} at a path it did not ask \`path()\` for`,
      );
  }

  cleanup(): void {
    rmSync(dirname(this.root), { recursive: true, force: true });
  }
}

/**
 * Copies that are used again: a case gets one as the base is, and what it changed is put back when
 * it returns it. For a file of several hundred cases, where copying the whole factory for each and
 * removing it again takes longer than the case.
 */
export class FixturePool {
  private readonly made = new Set<Fixture>();
  private readonly free: Fixture[] = [];

  take(base: Base): Fixture {
    const at = this.free.findIndex((f) => f.base === base);
    const kept = at === -1 ? undefined : this.free.splice(at, 1)[0];
    const fixture = kept ?? Fixture.copy(base);
    this.made.add(fixture);
    return fixture;
  }

  /** Not called for a case that failed: its copy is not used again. */
  giveBack(fixture: Fixture): void {
    fixture.restore();
    this.free.push(fixture);
  }

  /** Fails the file when a case changed a copy in a way that was not put back. */
  removeAll(): void {
    try {
      for (const fixture of this.free) fixture.checkRestored();
    } finally {
      for (const fixture of this.made) fixture.cleanup();
    }
  }
}
