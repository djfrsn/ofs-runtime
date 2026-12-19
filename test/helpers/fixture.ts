/**
 * Temporary copies of fixture factories with named mutations.
 * Every copy lives under `os.tmpdir()` and is removed by `cleanup()`.
 */
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

export class Fixture {
  readonly root: string;

  private constructor(root: string) {
    this.root = root;
  }

  static copy(base: Base): Fixture {
    const holder = mkdtempSync(join(tmpdir(), "ofs-m1-"));
    const root = join(holder, "factory");
    cpSync(BASES[base], root, { recursive: true });
    return new Fixture(root);
  }

  path(rel: string): string {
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

  cleanup(): void {
    rmSync(dirname(this.root), { recursive: true, force: true });
  }
}
