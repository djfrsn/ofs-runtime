/**
 * Which files of a factory's folder are kept for the commands that run them (docs/execution.md,
 * "Which files a command runs"), and which texts name the folder. That a task runs the kept files
 * is in `test/runtime/own-files.test.ts`.
 */
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepFactory } from "../../src/exec/factory-digest.js";
import { folderOf, onKeptFolder } from "../../src/exec/factory-folder.js";
import { Store } from "../../src/exec/store.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** A factory folder with a script, and a blueprint whose one stage, `ext`, has this check. */
function withCheck(check: string) {
  const root = join(ctx.home, "factory");
  mkdirSync(join(root, "scripts"), { recursive: true });
  writeFileSync(join(root, "scripts/run.sh"), "echo run\n");
  chmodSync(join(root, "scripts/run.sh"), 0o755);
  const factory = makeFactory({
    name: "folder",
    root,
    workers: { boss: { role: "foreman" } },
    blueprint: {
      worker: "boss",
      start: "ext",
      stages: {
        ext: {
          worker: "boss",
          prompt: `Read ${root}/README.md.`,
          to: "end",
          x: { checks: [{ name: "it", run: check.replaceAll("ROOT", root) }] },
        },
      },
    },
  });
  return { root, factory };
}

const paths = (list: readonly { path: string }[] | undefined) =>
  list?.map(({ path }) => path);

describe("the files kept for a factory's commands", () => {
  it.each([
    ["ROOT/scripts/run.sh", true],
    ['sh "ROOT/scripts/run.sh" now', true],
    ["DIR=ROOT; cd $DIR", true],
    ["ROOT-2/run.sh", false],
    ["/elsewhereROOT/run.sh", false],
    ["scripts/run.sh", false],
  ])("are read when a command names the folder: %s", (check, kept) => {
    const { root, factory } = withCheck(check);
    // A prompt that names the folder is no command, though the stage has the name `ext`.
    const folder = folderOf(factory, root, root);
    expect(folder !== undefined).toBe(kept);
  });

  it("leave out .git, and keep a linked folder and node_modules as links", () => {
    const { root, factory } = withCheck("ROOT/scripts/run.sh");
    for (const name of [".git", "node_modules/dep"]) {
      mkdirSync(join(root, name), { recursive: true });
      writeFileSync(join(root, name, "file"), "");
    }
    mkdirSync(join(ctx.home, "shared"));
    symlinkSync(join(ctx.home, "shared"), join(root, "linked"), "junction");
    const folder = folderOf(factory, root, root);
    expect(paths(folder?.files)).toEqual(["scripts/run.sh"]);
    expect(paths(folder?.links)).toEqual(["linked", "node_modules"]);
  });

  it("are written once for the tasks of the copy, whose commands name them", () => {
    const { root, factory } = withCheck("ROOT/scripts/run.sh");
    const folder = folderOf(factory, root, root);
    if (folder === undefined) throw new Error("the folder is kept");
    factory.folder = folder;
    const store = Store.open(factory);
    const kept = [onKeptFolder(store, factory), onKeptFolder(store, factory)];
    const stages = kept.map((one) => one.blueprint?.root.stages["ext"]);
    expect(stages[1]).toEqual(stages[0]);
    // The prompt is as it was: only commands are rewritten.
    expect(stages[0]).toMatchObject({ prompt: `Read ${root}/README.md.` });
    const at = join(store.paths.dir, "factory-files");
    const [id, ...more] = readdirSync(at);
    expect(more).toEqual([]);
    // The command goes on after the folder as it was written, with `/` on Windows too.
    const script = `${join(at, id ?? "")}/scripts/run.sh`;
    expect(stages[0]?.ext).toEqual({
      "x-ofs": { checks: [{ name: "it", run: script }] },
    });
    expect(readFileSync(script, "utf8")).toBe("echo run\n");
    if (process.platform !== "win32")
      expect(statSync(script).mode & 0o777).toBe(0o700);
  });

  it.skipIf(process.platform === "win32")(
    "are written for this user alone, as a private file beside the scripts was",
    () => {
      const { root, factory } = withCheck("ROOT/scripts/run.sh");
      writeFileSync(join(root, ".env"), "SECRET=1\n", { mode: 0o600 });
      const folder = folderOf(factory, root, root);
      if (folder === undefined) throw new Error("the folder is kept");
      factory.folder = folder;
      const store = Store.open(factory);
      keepFactory(store, factory);
      onKeptFolder(store, factory);
      const at = join(store.paths.dir, "factory-files");
      const files = [
        join(at, readdirSync(at)[0] ?? "", ".env"),
        ...folder.files.map(({ sha256 }) => join(store.blobDir, sha256)),
      ];
      expect(files).toHaveLength(3);
      for (const file of files) expect(statSync(file).mode & 0o077).toBe(0);
    },
  );
});
