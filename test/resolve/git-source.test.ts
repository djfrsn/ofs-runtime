/**
 * The git source against local repositories created in a temp directory (no network):
 * branches, tags, commits, a sub-path, the cache, refresh and offline behaviour.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import { ResolveError } from "../../src/resolve/errors.js";
import {
  GitSource,
  type GitSourceSpec,
} from "../../src/resolve/sources/index.js";
import { Fixture } from "../helpers/fixture.js";
import {
  commitAll,
  git,
  RegistryWriter,
  writeTestRegistry,
} from "../helpers/registry.js";
import { pathToFileURL } from "node:url";

let holder: string;
let repo: string;
let url: string;
let first: string;
const saved: Record<string, string | undefined> = {};

function bumpMaker(dir: string, version: string): string {
  new RegistryWriter(dir).worker(
    "crew/maker",
    { version, agentType: "CUSTOM", model: `maker-${version}` },
    "You build.\n",
  );
  return commitAll(dir, `maker ${version}`);
}

function source(
  spec: Partial<GitSourceSpec>,
  cache: string,
  extra: { refresh?: boolean; offline?: boolean } = {},
): GitSource {
  return new GitSource(
    { git: url, ...spec },
    { cacheDir: join(holder, cache), ...extra },
  );
}

const makerVersions = (s: GitSource): string[] =>
  s.listVersions("worker", "crew/maker").map((v) => v.version);

function codeOf(fn: () => void): string {
  try {
    fn();
    return "ok";
  } catch (err) {
    return err instanceof ResolveError ? err.code : String(err);
  }
}

beforeAll(() => {
  // Isolate git from the machine's configuration for the source's own git commands too.
  for (const key of ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM"])
    saved[key] = process.env[key];
  process.env["GIT_CONFIG_GLOBAL"] = "/dev/null";
  process.env["GIT_CONFIG_NOSYSTEM"] = "1";
  holder = mkdtempSync(join(tmpdir(), "ofs-m2-git-"));
  repo = join(holder, "git-registry");
  writeTestRegistry(repo);
  first = commitAll(repo, "registry", true); // maker 1.1.0
  git(["tag", "v1"], repo);
  git(["branch", "release"], repo);
  bumpMaker(repo, "1.2.0");
  url = pathToFileURL(repo).href;
});

afterAll(() => {
  rmSync(holder, { recursive: true, force: true });
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

/** Fetching refs into the cache, reusing it, and reading a sub-path. */
function fetching(): void {
  it("fetches a branch shallowly into the cache and reads it as a registry", () => {
    const s = source({ ref: "main" }, "cache-branch");
    expect(makerVersions(s)).toEqual(["1.2.0", "0.9.0"]);
    expect(s.description).toBe("git:file:git-registry@main");
    expect(
      readdirSync(join(holder, "cache-branch")).filter(
        (n) => !n.startsWith("."),
      ),
    ).toHaveLength(1);
    expect(git(["rev-list", "--count", "HEAD"], s.checkoutDir)).toBe("1");
  });

  it("fetches a tag, another branch, the default branch and a 40-hex commit that is not a tip", () => {
    expect(makerVersions(source({ ref: "v1" }, "cache-tag"))).toEqual([
      "1.1.0",
      "0.9.0",
    ]);
    expect(makerVersions(source({ ref: "release" }, "cache-release"))).toEqual([
      "1.1.0",
      "0.9.0",
    ]);
    expect(makerVersions(source({}, "cache-default"))).toEqual([
      "1.2.0",
      "0.9.0",
    ]);
    expect(makerVersions(source({ ref: first }, "cache-sha"))).toEqual([
      "1.1.0",
      "0.9.0",
    ]);
  });

  it("reuses the cache until a refresh is requested", () => {
    // Only this case advances main. Other cases must always see the 1.2.0 tip.
    const changing = join(holder, "changing");
    cpSync(repo, changing, { recursive: true });
    const spec = { git: pathToFileURL(changing).href, ref: "main" };
    const cache = "cache-reuse";
    expect(makerVersions(source(spec, cache))).toEqual(["1.2.0", "0.9.0"]);
    bumpMaker(changing, "1.3.0");
    expect(makerVersions(source(spec, cache))).toEqual(["1.2.0", "0.9.0"]);
    expect(makerVersions(source(spec, cache, { refresh: true }))).toEqual([
      "1.3.0",
      "0.9.0",
    ]);
    expect(makerVersions(source(spec, cache))).toEqual(["1.3.0", "0.9.0"]);
  });

  it("reads a registry below a sub-path of the repository", () => {
    const nested = join(holder, "nested-repo");
    writeTestRegistry(join(nested, "components"));
    commitAll(nested, "nested", true);
    const s = new GitSource(
      { git: pathToFileURL(nested).href, path: "components" },
      { cacheDir: join(holder, "cache-nested") },
    );
    expect(makerVersions(s)).toEqual(["1.1.0", "0.9.0"]);
    expect(s.description).toBe("git:file:nested-repo#components");
  });
}

/** Offline use, failures, unsafe options, and use through a factory. */
function failuresAndFactoryUse(): void {
  it("works offline from the cache; a failed refresh falls back to it with a warning; no cache is an error", () => {
    const gone = join(holder, "gone-repo");
    writeTestRegistry(gone);
    commitAll(gone, "gone", true);
    const spec = { git: pathToFileURL(gone).href };
    const cacheDir = join(holder, "cache-offline");
    expect(
      new GitSource(spec, { cacheDir }).listVersions("worker", "crew/maker"),
    ).toHaveLength(2);
    rmSync(gone, { recursive: true, force: true });

    expect(
      new GitSource(spec, { cacheDir, offline: true }).listVersions(
        "worker",
        "crew/maker",
      ),
    ).toHaveLength(2);
    const refreshed = new GitSource(spec, { cacheDir, refresh: true });
    expect(refreshed.listVersions("worker", "crew/maker")).toHaveLength(2);
    expect(refreshed.warnings).toHaveLength(1);
    expect(refreshed.warnings[0]).toContain("using the cached copy");
    expect(refreshed.warnings[0]).not.toContain(holder);

    expect(
      codeOf(() =>
        new GitSource(spec, {
          cacheDir: join(holder, "cache-empty"),
          offline: true,
        }).listVersions("worker", "crew/maker"),
      ),
    ).toBe("extends/source-unavailable");
    expect(
      codeOf(() =>
        new GitSource(spec, {
          cacheDir: join(holder, "cache-empty"),
        }).listVersions("worker", "crew/maker"),
      ),
    ).toBe("extends/source-unavailable");
    // A failed fetch leaves no partial cache entry behind.
    expect(readdirSync(join(holder, "cache-empty"))).toEqual([]);
  });

  it("a missing ref is a source error naming the source, without machine paths", () => {
    try {
      source({ ref: "no-such-branch" }, "cache-missing").listVersions(
        "worker",
        "crew/maker",
      );
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ResolveError);
      if (!(err instanceof ResolveError)) throw err;
      expect(err.code).toBe("extends/source-unavailable");
      expect(err.message).toContain("git:file:git-registry@no-such-branch");
      expect(err.message).not.toContain(holder);
    }
  });

  it("rejects options that git would read as flags, and paths that leave the repository", () => {
    expect(
      codeOf(
        () =>
          new GitSource(
            { git: url, ref: "--upload-pack=x" },
            { cacheDir: join(holder, "c") },
          ),
      ),
    ).toBe("extends/source-unavailable");
    expect(
      codeOf(
        () =>
          new GitSource(
            { git: url, path: "../outside" },
            { cacheDir: join(holder, "c") },
          ),
      ),
    ).toBe("extends/source-unavailable");
  });

  it("names a file: source by its last folder on every platform, without the machine path", () => {
    const named = (address: string) =>
      new GitSource({ git: address }, { cacheDir: join(holder, "c") })
        .description;
    // As pathToFileURL writes a Windows path, and as a person might type one.
    expect(named("file:///C:/work/registry.git")).toBe("git:file:registry");
    expect(named("file://C:\\work\\registry\\")).toBe("git:file:registry");
    // A host in the URL: a share on Windows, not a local path elsewhere.
    expect(named("file://server/share/registry")).toBe("git:file:registry");
    expect(named("D:\\work\\registry")).toBe("git:local:registry");
  });

  it("resolves a factory through x-ofs.sources git entries and the cache directory option", async () => {
    const f = Fixture.copy("minimal");
    try {
      f.set("factory.yaml", ["x-ofs"], {
        sources: [{ git: url, ref: "release" }],
      });
      f.set("factory.yaml", ["blueprint"], {
        worker: "foreman",
        start: { to: "work" },
        stages: { work: { extends: "warp/loop@^2", to: "end" } },
      });
      const cacheDir = join(holder, "cache-factory");
      const result = await validateFactory(f.root, { cacheDir });
      expect(result.diagnostics).toEqual([]);
      expect(result.effective!.components).toContainEqual({
        kind: "worker",
        ref: "warp/crew/maker@^1",
        version: "1.1.0",
        source: "git:file:git-registry@release",
      });
      expect(existsSync(cacheDir)).toBe(true);
      // Offline from the cache.
      expect(
        (await validateFactory(f.root, { cacheDir, offline: true }))
          .diagnostics,
      ).toEqual([]);
    } finally {
      f.cleanup();
    }
  });
}

describe("git component source", () => {
  fetching();
  failuresAndFactoryUse();
});
