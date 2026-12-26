/**
 * What changed in a factory's files between the copy a task runs on and the files as they are now,
 * file by file. A copy is the resolved factory and not the files it was read from
 * (`exec/factory-digest.ts`), so each part is set out under the file that defines it: a worker's
 * and a scorer's under their own, a stage's prompt under the file the blueprint names for it, and
 * everything else under `factory.yaml`. Both sides are set out in the same way, so what differs is
 * what the digest covers. A file of the folder kept for the commands is named alone: it may hold a
 * secret.
 */
import { stringify } from "yaml";
import { type DigestedFactory, digestedPart } from "../exec/factory-digest.js";
import { walkRawStages } from "../load/blueprint-walk.js";
import { isObject, isString } from "../load/json.js";
import type { EffectiveFactory, Scope, Stage } from "../model/types.js";
import { insideRoot } from "../resolve/prompt-file.js";

/** One file that differs. Without its texts it is one of the folder kept for the commands. */
export interface FactoryFileChange {
  path: string;
  kind: "added" | "removed" | "changed";
  /** What it said for the task, and what it says now; null where there is no such file. */
  before?: string | null;
  after?: string | null;
}

/** The same data gives the same text, whatever order its keys were read in. */
const yaml = (value: unknown) =>
  stringify(value, {
    sortMapEntries: true,
    lineWidth: 0,
    aliasDuplicateObjects: false,
  });

const withFields = (fields: unknown, body: string) =>
  `---\n${yaml(fields)}---\n${body}`;

/** The file the blueprint names for a stage's prompt, by the stage's name. */
function promptFiles(blueprint: unknown): Map<string, string> {
  const files = new Map<string, string>();
  walkRawStages(blueprint, "/blueprint", ({ name, stage }) => {
    const prompt = stage["prompt"];
    const file = isObject(prompt) ? prompt["file"] : undefined;
    const path = isString(file) ? insideRoot(file) : undefined;
    if (path !== undefined) files.set(name, path);
  });
  return files;
}

type Files = Map<string, string>;

/** The scope with a prompt's file in its place where it has one; the prompt is put in `files`. */
function scopeOf(scope: Scope, named: Files, files: Files): Scope {
  const stageOf = (stage: Stage): Stage => {
    if (stage.kind === "scope")
      return { ...stage, scope: scopeOf(stage.scope, named, files) };
    const file = named.get(stage.name);
    if (file === undefined || stage.importedFrom !== undefined) return stage;
    files.set(file, stage.prompt);
    return { ...stage, prompt: file };
  };
  const stages = Object.entries(scope.stages).map(([name, stage]) => [
    name,
    stageOf(stage),
  ]);
  return { ...scope, stages: Object.fromEntries(stages) };
}

/** What the digest covers, set out as files. */
function filesOf(factory: DigestedFactory, named: Files): Files {
  const { workers, scorers, blueprint, folder: _, ...rest } = factory;
  const files: Files = new Map();
  for (const [id, { prompt, ...worker }] of Object.entries(workers))
    files.set(
      worker.local ? `workers/${id}/worker.md` : id,
      withFields(worker, prompt),
    );
  for (const [slug, { data, body }] of Object.entries(scorers))
    files.set(`scorers/${slug}/scorer.md`, withFields(data, body));
  const root = blueprint && scopeOf(blueprint.root, named, files);
  files.set(
    "factory.yaml",
    yaml({ ...rest, blueprint: blueprint && { ...blueprint, root } }),
  );
  return files;
}

const folderOf = ({ folder }: DigestedFactory): Files =>
  new Map(folder?.files.map((file) => [file.path, file.sha256]));

const pathsOf = (one: Files, other: Files) =>
  new Set([...one.keys(), ...other.keys()]);

const kindOf = (path: string, old: Files, now: Files) =>
  !old.has(path) ? "added" : !now.has(path) ? "removed" : "changed";

/** The files that differ, by their paths. */
export function factoryChange(
  copy: DigestedFactory,
  present: EffectiveFactory,
): FactoryFileChange[] {
  const named = promptFiles(present.loaded.factory.data["blueprint"]);
  const now = digestedPart(present);
  const [old, fresh] = [filesOf(copy, named), filesOf(now, named)];
  const changed = new Map<string, FactoryFileChange>();
  for (const path of pathsOf(old, fresh)) {
    const before = old.get(path) ?? null;
    const after = fresh.get(path) ?? null;
    if (before !== after)
      changed.set(path, {
        path,
        kind: kindOf(path, old, fresh),
        before,
        after,
      });
  }
  // A folder is kept only where a command names it: without one on both sides there is nothing to compare.
  if (copy.folder !== undefined && now.folder !== undefined) {
    const [was, is] = [folderOf(copy), folderOf(now)];
    for (const path of pathsOf(was, is))
      if (was.get(path) !== is.get(path) && !changed.has(path))
        changed.set(path, { path, kind: kindOf(path, was, is) });
  }
  return [...changed.values()].toSorted((a, b) => (a.path < b.path ? -1 : 1));
}
