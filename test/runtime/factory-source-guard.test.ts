/**
 * A factory read from a branch against what the checkout and the machine do meanwhile
 * (docs/config.md, D-ref-1, D-ref-4): a symbolic link where the factory's folder was, a copy
 * that lost a file, a registry entry changed during `ofs register`, `ofs doctor --offline` and
 * git components, names git holds as they are, the control room and an alias, and the improve
 * report.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { factorySnapshotPath } from "../../src/exec/home.js";
import { improveReport } from "../../src/improve/read.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { viewedSourceFolder } from "../../src/registry/factory-repositories.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { commitAll, writeTestRegistry } from "../helpers/registry.js";
import {
  EDITED,
  REPORT,
  commitEntry,
  editReport,
  factoryRepo,
  machine,
  register,
  started,
} from "./factory-source-helpers.js";
import { gitIn, personEnv, present, useTemp, writeFactory } from "./helpers.js";

const temp = useTemp();

/** The copy of the commit `main` names, as the registry of `home` would read it. */
function copyOf(home: string, repo: string): string {
  const env = personEnv({ OFS_HOME: home });
  const entry = present(readConfig(env).factories[0], "the factory");
  return factorySnapshotPath(entry.path, gitIn(repo, "rev-parse", "main"), env);
}

describe("the checkout around a factory read from a branch", () => {
  it.skipIf(process.platform === "win32")(
    "does not follow a symbolic link the checkout put where the factory's folder was",
    async () => {
      const repo = factoryRepo(temp("link-repo"), "linked");
      // Another factory of the same name elsewhere in the repository, with another prompt.
      writeFactory(join(repo, "decoy"), { name: "linked", repositories: [] });
      editReport(repo);
      const yaml = readFileSync(join(repo, "factory", "factory.yaml"), "utf8");
      writeFileSync(join(repo, "decoy", "factory.yaml"), yaml);
      gitIn(repo, "checkout", "-q", "--", "factory");
      gitIn(repo, "add", ".");
      gitIn(repo, "commit", "-q", "-m", "a decoy");
      const m = machine(temp, "link", "linked");
      expect((await register(m, repo, "--branch", "main")).code).toBe(0);
      rmSync(join(repo, "factory"), { recursive: true });
      symlinkSync("decoy", join(repo, "factory"));

      const task = await started(m);
      const done = await m.run(["answer", task.gateId, "approve"]);
      expect(done.code, done.err).toBe(0);
      expect(m.reportPrompts()[0]).toContain(REPORT);
      expect(m.reportPrompts()[0]).not.toContain(EDITED);
    },
  );

  it("copies a commit again when its copy lost a file other than factory.yaml", async () => {
    const repo = factoryRepo(temp("lost-repo"), "lost");
    const m = machine(temp, "lost", "lost");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const task = await started(m);
    const worker = join(
      copyOf(m.home, repo),
      "tree",
      "factory",
      "workers",
      "implementer",
      "worker.md",
    );
    rmSync(worker);

    const done = await m.run(["answer", task.gateId, "approve"]);
    expect(done.code, done.err).toBe(0);
    expect(done.out).toContain(`task ${task.taskId} completed`);
    expect(existsSync(worker)).toBe(true);
  });

  it("keeps a leading byte-order mark of a file name", async () => {
    const repo = factoryRepo(temp("bom-repo"), "marked");
    commitEntry(repo, "factory/﻿note.md", "100644", "marked\n");
    const m = machine(temp, "bom", "marked");
    const registered = await register(m, repo, "--branch", "main");
    expect(registered.code, registered.err).toBe(0);
    expect(
      existsSync(join(copyOf(m.home, repo), "tree", "factory", "﻿note.md")),
    ).toBe(true);
  });

  it.runIf(process.platform === "win32")(
    "copies a source folder named with Windows separators, as the loader resolves it",
    async () => {
      const repo = temp("backslash-repo");
      gitIn(repo, "init", "-q", "-b", "main");
      writeFactory(join(repo, "factory"), {
        name: "backslashed",
        repositories: [],
        factoryExtra: "x-ofs:\n  sources:\n    - path: ..\\components\n",
      });
      mkdirSync(join(repo, "components"));
      writeFileSync(join(repo, "components", "note.md"), "kept\n");
      gitIn(repo, "add", ".");
      gitIn(repo, "commit", "-q", "-m", "a factory and its components");
      const m = machine(temp, "backslash", "backslashed");
      expect((await register(m, repo, "--branch", "main")).code).toBe(0);
      expect(
        existsSync(join(copyOf(m.home, repo), "tree", "components", "note.md")),
      ).toBe(true);
    },
  );
});

describe("the registry during ofs register", () => {
  it("refuses to write over an entry another command changed while it validated", async () => {
    const repo = factoryRepo(temp("race-reg-repo"), "raced");
    const home = temp("race-reg-home");
    const env = personEnv({ OFS_HOME: home });
    await registerFactory(join(repo, "factory"), { env });
    gitIn(repo, "branch", "other");
    await expect(
      registerFactory(join(repo, "factory"), {
        env,
        source: { branch: "main" },
        // Another command sets the source meanwhile.
        confirmSourceChange: () =>
          updateConfig(env, (c) => {
            for (const f of c.factories) f.source = { branch: "other" };
          }),
      }),
    ).rejects.toThrow("changed while it was registered");
    expect(readConfig(env).factories[0]?.source).toEqual({ branch: "other" });
  });
});

describe("commands that only read", () => {
  it("ofs doctor --offline fetches no git component of the branch's factory", async () => {
    const components = temp("offline-components");
    writeTestRegistry(components);
    commitAll(components, "registry", true);
    const repo = temp("offline-git-repo");
    gitIn(repo, "init", "-q", "-b", "main");
    writeFactory(join(repo, "factory"), {
      name: "gitsourced",
      repositories: [],
      factoryExtra: `x-ofs:\n  sources:\n    - git: ${pathToFileURL(components).href}\n`,
    });
    mkdirSync(join(repo, "factory", "workers", "maker"));
    writeFileSync(
      join(repo, "factory", "workers", "maker", "worker.md"),
      "---\nextends: warp/crew/maker@^1\n---\n",
    );
    gitIn(repo, "add", ".");
    gitIn(repo, "commit", "-q", "-m", "a factory with a git component");
    const m = machine(temp, "offline-git", "gitsourced");
    await register(m, repo, "--branch", "main");
    const cache = join(m.home, "cache");
    rmSync(cache, { recursive: true, force: true });

    const doctor = await m.run(["doctor", "--offline"]);
    expect(`${doctor.out}${doctor.err}`).toContain("has no cached copy");
    expect(existsSync(cache)).toBe(false);
  });

  it("the control room does not read a source branch that became an alias", async () => {
    const repo = factoryRepo(temp("alias-view-repo"), "viewed");
    gitIn(repo, "branch", "topic");
    const m = machine(temp, "alias-view", "viewed");
    expect((await register(m, repo, "--branch", "topic")).code).toBe(0);
    const env = personEnv({ OFS_HOME: m.home });
    const entry = present(readConfig(env).factories[0], "the factory");
    expect(viewedSourceFolder(entry, env)).toBeDefined();
    gitIn(repo, "branch", "-q", "-D", "topic");
    gitIn(repo, "symbolic-ref", "refs/heads/topic", "refs/heads/main");
    expect(viewedSourceFolder(entry, env)).toBeUndefined();
  });

  it("the improve report reads the settings of the branch, not of the working tree", async () => {
    const repo = temp("improve-repo");
    gitIn(repo, "init", "-q", "-b", "main");
    writeFactory(join(repo, "factory"), {
      name: "improved",
      repositories: [],
      factoryExtra: "x-ofs:\n  improve:\n    minSignals: 7\n",
    });
    gitIn(repo, "add", ".");
    gitIn(repo, "commit", "-q", "-m", "a factory");
    const m = machine(temp, "improve", "improved");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const file = join(repo, "factory", "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("minSignals: 7", "minSignals: 2"),
    );
    const env = personEnv({ OFS_HOME: m.home });
    const home = new ReadHome({ env });
    try {
      const entry = present(home.registered()[0], "the factory");
      expect((await improveReport(home, entry, env)).settings.minSignals).toBe(
        7,
      );
    } finally {
      home.close();
    }
  });
});
