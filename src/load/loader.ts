/**
 * Reads a factory tree from disk (SPEC §2–3): discovers resources by path, parses YAML
 * and Markdown-with-frontmatter files, and collects skill files. No schema validation.
 */
import { resolve } from "node:path";
import type {
  Diagnostic,
  LoadedBenchmarkSuite,
  LoadedFactory,
  LoadedMarkdownFile,
  LoadedYamlFile,
} from "../model/types.js";
import { diag } from "./codes.js";
import { type Entry, entryKind, listEntries, readText } from "./fs.js";
import { parseMarkdownWithFrontmatter } from "./frontmatter.js";
import { parseYamlMapping } from "./yaml.js";

/** Names of resources whose definition file is present, whether or not it parsed. */
export interface PresentNames {
  workers: Set<string>;
  automations: Set<string>;
  runners: Set<string>;
  webhooks: Set<string>;
  scorers: Set<string>;
  /** Suite slug -> task slugs with a `tasks/<slug>.yaml` file. */
  tasks: Map<string, Set<string>>;
}

export interface LoadResult {
  /** Present when `factory.yaml` was read and parsed. */
  loaded?: LoadedFactory;
  /** Everything that parsed, even without a usable `factory.yaml`. */
  tree: FactoryTree;
  diagnostics: Diagnostic[];
}

export interface FactoryTree extends Omit<LoadedFactory, "factory"> {
  factory?: LoadedYamlFile;
  present: PresentNames;
}

function yamlFile(
  root: string,
  file: string,
  diagnostics: Diagnostic[],
): LoadedYamlFile | undefined {
  const text = readText(root, file, diagnostics);
  if (text === undefined) return undefined;
  const data = parseYamlMapping(
    text,
    { file, emptyIsObject: false },
    diagnostics,
  );
  return data === undefined ? undefined : { file, data };
}

function markdownFile(
  root: string,
  file: string,
  diagnostics: Diagnostic[],
): LoadedMarkdownFile | undefined {
  const text = readText(root, file, diagnostics);
  if (text === undefined) return undefined;
  const doc = parseMarkdownWithFrontmatter(text, file, diagnostics);
  return doc === undefined
    ? undefined
    : { file, data: doc.data, body: doc.body };
}

/** Lists a resource folder (`workers`, `runners`, ...). Missing folders are empty. */
function folder(root: string, rel: string, diagnostics: Diagnostic[]): Entry[] {
  const kind = entryKind(root, rel);
  if (kind === "missing") return [];
  if (kind === "symlink") {
    diagnostics.push(
      diag("file/symlink", "is a symlink; symlinks are not followed", {
        file: rel,
      }),
    );
    return [];
  }
  if (kind !== "dir") {
    diagnostics.push(
      diag("layout/unexpected-entry", "expected a directory", { file: rel }),
    );
    return [];
  }
  return listEntries(root, rel, diagnostics) ?? [];
}

/**
 * Loads `<dir>/<name>/<fileName>` resources (workers, automations, scorers).
 * Returns the names whose definition file is present.
 */
function loadMarkdownResources(
  root: string,
  dir: string,
  fileName: string,
  into: Record<string, LoadedMarkdownFile>,
  diagnostics: Diagnostic[],
): Set<string> {
  const present = new Set<string>();
  for (const entry of folder(root, dir, diagnostics)) {
    const rel = `${dir}/${entry.name}`;
    if (entry.kind === "symlink") {
      diagnostics.push(
        diag("file/symlink", "is a symlink; symlinks are not followed", {
          file: rel,
        }),
      );
      continue;
    }
    if (entry.kind !== "dir") {
      diagnostics.push(
        diag(
          "layout/unexpected-entry",
          `expected a directory ${dir}/<name>/ holding ${fileName}`,
          { file: rel },
        ),
      );
      continue;
    }
    const file = `${rel}/${fileName}`;
    const kind = entryKind(root, file);
    if (kind === "missing") {
      diagnostics.push(
        diag(
          "layout/missing-resource-file",
          `has no ${fileName}; the directory is ignored`,
          { file: rel },
        ),
      );
      continue;
    }
    present.add(entry.name);
    const loaded = markdownFile(root, file, diagnostics);
    if (loaded) into[entry.name] = loaded;
  }
  return present;
}

/** Loads `<dir>/<name>.yaml` resources (runners, webhooks). */
function loadYamlResources(
  root: string,
  dir: string,
  into: Record<string, LoadedYamlFile>,
  diagnostics: Diagnostic[],
): Set<string> {
  const present = new Set<string>();
  for (const entry of folder(root, dir, diagnostics)) {
    const rel = `${dir}/${entry.name}`;
    if (!entry.name.endsWith(".yaml") || entry.kind === "dir") {
      const hint = entry.name.endsWith(".yml")
        ? "; use the .yaml extension"
        : "";
      diagnostics.push(
        diag(
          "layout/unexpected-entry",
          `expected ${dir}/<name>.yaml${hint}; ignored`,
          { file: rel },
        ),
      );
      continue;
    }
    const name = entry.name.slice(0, -".yaml".length);
    present.add(name);
    const loaded = yamlFile(root, rel, diagnostics);
    if (loaded) into[name] = loaded;
  }
  return present;
}

interface TreeSuite {
  suite?: LoadedYamlFile;
  tasks: Record<string, LoadedYamlFile>;
}

function loadBenchmarks(
  root: string,
  suites: Record<string, TreeSuite>,
  tasksPresent: Map<string, Set<string>>,
  diagnostics: Diagnostic[],
): void {
  for (const entry of folder(root, "benchmarks", diagnostics)) {
    const rel = `benchmarks/${entry.name}`;
    if (entry.kind === "symlink") {
      diagnostics.push(
        diag("file/symlink", "is a symlink; symlinks are not followed", {
          file: rel,
        }),
      );
      continue;
    }
    if (entry.kind !== "dir") {
      diagnostics.push(
        diag(
          "layout/unexpected-entry",
          "expected a directory benchmarks/<suite-slug>/ holding suite.yaml",
          { file: rel },
        ),
      );
      continue;
    }
    const suiteFile = `${rel}/suite.yaml`;
    if (entryKind(root, suiteFile) === "missing") {
      diagnostics.push(
        diag(
          "layout/missing-resource-file",
          "has no suite.yaml; the directory is ignored",
          { file: rel },
        ),
      );
      continue;
    }
    const suite: TreeSuite = { tasks: {} };
    const loadedSuite = yamlFile(root, suiteFile, diagnostics);
    if (loadedSuite) suite.suite = loadedSuite;
    const present = new Set<string>();
    for (const task of folder(root, `${rel}/tasks`, diagnostics)) {
      const taskRel = `${rel}/tasks/${task.name}`;
      if (!task.name.endsWith(".yaml") || task.kind === "dir") {
        diagnostics.push(
          diag(
            "layout/unexpected-entry",
            `expected ${rel}/tasks/<task-slug>.yaml; ignored`,
            { file: taskRel },
          ),
        );
        continue;
      }
      const slug = task.name.slice(0, -".yaml".length);
      present.add(slug);
      const loadedTask = yamlFile(root, taskRel, diagnostics);
      if (loadedTask) suite.tasks[slug] = loadedTask;
    }
    tasksPresent.set(entry.name, present);
    suites[entry.name] = suite;
  }
}

/** Collects `SKILL.md` files below `rel`. Symlinks are reported as warnings and skipped. */
function collectSkills(
  root: string,
  rel: string,
  out: string[],
  diagnostics: Diagnostic[],
): void {
  const kind = entryKind(root, rel);
  if (kind === "missing") return;
  if (kind === "symlink") {
    diagnostics.push(
      diag(
        "file/symlink",
        "is a symlink inside a skills tree; not followed",
        { file: rel },
        "warning",
      ),
    );
    return;
  }
  if (kind !== "dir") return;
  for (const entry of listEntries(root, rel, diagnostics) ?? []) {
    const child = `${rel}/${entry.name}`;
    if (entry.kind === "symlink") {
      diagnostics.push(
        diag(
          "file/symlink",
          "is a symlink inside a skills tree; not followed",
          { file: child },
          "warning",
        ),
      );
    } else if (entry.kind === "dir") {
      collectSkills(root, child, out, diagnostics);
    } else if (entry.kind === "file" && entry.name === "SKILL.md") {
      out.push(child);
    }
  }
}

/** Reads a factory tree. Never throws for a malformed factory. */
export function readFactoryTree(rootDir: string): LoadResult {
  const root = resolve(rootDir);
  const diagnostics: Diagnostic[] = [];
  const tree: FactoryTree = {
    root,
    workers: {},
    automations: {},
    runners: {},
    webhooks: {},
    scorers: {},
    benchmarks: {},
    skillFiles: [],
    present: {
      workers: new Set(),
      automations: new Set(),
      runners: new Set(),
      webhooks: new Set(),
      scorers: new Set(),
      tasks: new Map(),
    },
  };

  const rootKind = entryKind(root, "");
  if (rootKind !== "dir" && rootKind !== "symlink") {
    diagnostics.push(
      diag("layout/missing-factory", "the factory root is not a directory"),
    );
    return { tree, diagnostics };
  }

  const factoryKind = entryKind(root, "factory.yaml");
  if (factoryKind === "missing") {
    diagnostics.push(
      diag("layout/missing-factory", "no factory.yaml at the factory root"),
    );
  } else {
    const factory = yamlFile(root, "factory.yaml", diagnostics);
    if (factory) tree.factory = factory;
  }

  tree.present.workers = loadMarkdownResources(
    root,
    "workers",
    "worker.md",
    tree.workers,
    diagnostics,
  );
  tree.present.automations = loadMarkdownResources(
    root,
    "automations",
    "automation.md",
    tree.automations,
    diagnostics,
  );
  tree.present.scorers = loadMarkdownResources(
    root,
    "scorers",
    "scorer.md",
    tree.scorers,
    diagnostics,
  );
  tree.present.runners = loadYamlResources(
    root,
    "runners",
    tree.runners,
    diagnostics,
  );
  tree.present.webhooks = loadYamlResources(
    root,
    "webhooks",
    tree.webhooks,
    diagnostics,
  );

  const suites: Record<string, TreeSuite> = {};
  loadBenchmarks(root, suites, tree.present.tasks, diagnostics);
  for (const [slug, suite] of Object.entries(suites)) {
    if (suite.suite)
      tree.benchmarks[slug] = {
        slug,
        suite: suite.suite,
        tasks: suite.tasks,
      } satisfies LoadedBenchmarkSuite;
  }

  collectSkills(root, "skills", tree.skillFiles, diagnostics);
  for (const name of [...tree.present.workers].sort()) {
    collectSkills(root, `workers/${name}/skills`, tree.skillFiles, diagnostics);
  }
  tree.skillFiles.sort();

  const result: LoadResult = { tree, diagnostics };
  if (tree.factory) {
    const { present: _present, factory, ...rest } = tree;
    result.loaded = { ...rest, factory };
  }
  return result;
}
