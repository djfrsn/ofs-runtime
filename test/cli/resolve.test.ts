import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { parseSourceArg } from "../../src/cli/commands/resolve.js";
import { runCli } from "../../src/cli/program.js";
import { Fixture } from "../helpers/fixture.js";
import { writeTestRegistry } from "../helpers/registry.js";

const EXAMPLE = fileURLToPath(
  new URL("../../examples/extends-factory", import.meta.url),
);
const COMPONENTS = fileURLToPath(
  new URL("../../examples/components", import.meta.url),
);

const created: Fixture[] = [];
afterAll(() => created.forEach((f) => f.cleanup()));

async function run(
  args: string[],
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await runCli(args, {
    stdout: (t) => void (out += t),
    stderr: (t) => void (err += t),
  });
  return { code, out, err };
}

describe("ofs validate with shared components", () => {
  it("the extends example is valid", async () => {
    const { code, out } = await run(["validate", EXAMPLE]);
    expect(out).toBe("valid (0 errors, 0 warnings)\n");
    expect(code).toBe(0);
  });

  it("--source adds a registry after the factory sources", async () => {
    const f = Fixture.copy("minimal");
    created.push(f);
    f.write("workers/x/worker.md", "---\nextends: warp/crew/maker@^1\n---\n");
    const without = await run(["validate", f.root]);
    expect(without.code).toBe(1);
    expect(without.out).toContain("extends/unresolved");
    writeTestRegistry(f.path("../registry"));
    const withSource = await run([
      "validate",
      f.root,
      "--source",
      f.path("../registry"),
    ]);
    expect(withSource.out).toBe("valid (0 errors, 0 warnings)\n");
    expect(withSource.code).toBe(0);
  });

  it("--offline with an uncached git source reports the source", async () => {
    const f = Fixture.copy("minimal");
    created.push(f);
    f.write("workers/x/worker.md", "---\nextends: warp/crew/maker@^1\n---\n");
    const saved = process.env["OFS_HOME"];
    process.env["OFS_HOME"] = f.path("../ofs-home");
    try {
      const { code, out } = await run([
        "validate",
        f.root,
        "--source",
        "example/components#main",
        "--offline",
      ]);
      expect(code).toBe(1);
      expect(out).toContain(
        "workers/x/worker.md:/extends error extends/source-unavailable component source git:example/components@main has no cached copy",
      );
    } finally {
      if (saved === undefined) delete process.env["OFS_HOME"];
      else process.env["OFS_HOME"] = saved;
    }
  });
});

/** What `ofs resolve --json` prints, as far as the tests read it. */
const ResolveJson = z.looseObject({
  valid: z.boolean(),
  factory: z.looseObject({
    components: z.array(z.json()),
    blueprint: z.looseObject({
      stages: z.array(
        z.looseObject({
          name: z.string(),
          scope: z
            .looseObject({
              stages: z.array(z.looseObject({ name: z.string() })),
            })
            .optional(),
        }),
      ),
    }),
  }),
});

describe("ofs resolve", () => {
  it("prints the expanded example factory", async () => {
    const { code, out } = await run(["resolve", EXAMPLE]);
    expect(code).toBe(0);
    expect(out).toMatchSnapshot();
  });

  it("--json prints a stable rendering without machine paths", async () => {
    const { code, out } = await run(["resolve", EXAMPLE, "--json"]);
    expect(code).toBe(0);
    const json = ResolveJson.parse(JSON.parse(out));
    expect(json.valid).toBe(true);
    expect(json.factory.components).toEqual([
      {
        kind: "blueprint",
        ref: "warp/draft-review@^2",
        version: "2.1.0",
        source: "path:../components",
      },
      {
        kind: "worker",
        ref: "warp/writers/author@^1",
        version: "1.2.0",
        source: "path:../components",
      },
      {
        kind: "worker",
        ref: "warp/writers/lead@^1",
        version: "1.0.0",
        source: "path:../components",
      },
    ]);
    expect(json.factory.blueprint.stages.map((s) => s.name)).toEqual([
      "intake",
      "change",
      "report",
    ]);
    expect(
      json.factory.blueprint.stages[1]!.scope!.stages.map((s) => s.name),
    ).toEqual(["outline", "draft", "critique"]);
    expect(out).not.toContain(EXAMPLE);
    expect(out).not.toMatch(/\/Users\/|\/home\/|\/private\//);
  });

  it("prints diagnostics and exits 1 when resolution fails", async () => {
    const f = Fixture.copy("minimal");
    created.push(f);
    f.set("factory.yaml", ["x-ofs"], { sources: [{ path: "../registry" }] });
    writeTestRegistry(f.path("../registry"));
    f.set("factory.yaml", ["blueprint"], {
      worker: "foreman",
      start: { to: "w" },
      stages: { w: { extends: "warp/loop@^5", to: "end" } },
    });
    const { code, out } = await run(["resolve", f.root]);
    expect(code).toBe(1);
    expect(out).toContain(
      'factory.yaml:/blueprint/stages/w/extends error extends/no-matching-version "warp/loop@^5": no version matches "^5"; available: 2.0.0, 1.3.0',
    );
  });

  it("rejects a --source that is neither a directory nor a git address", async () => {
    const { code, err } = await run([
      "resolve",
      EXAMPLE,
      "--source",
      "not a source",
    ]);
    expect(code).toBe(2);
    expect(err).toContain("not a git address");
  });
});

describe("--source parsing", () => {
  it("directories, git addresses and refs", () => {
    expect(parseSourceArg(COMPONENTS)).toEqual({ path: COMPONENTS });
    expect(parseSourceArg("warpdotdev/factory-components#release")).toEqual({
      git: "warpdotdev/factory-components",
      ref: "release",
    });
    expect(parseSourceArg("https://example.com/org/repo.git")).toEqual({
      git: "https://example.com/org/repo.git",
    });
    expect(parseSourceArg("git:owner/repo")).toEqual({ git: "owner/repo" });
    expect(() => parseSourceArg("-x")).toThrow();
    // A missing relative path stays a path (it fails as a source) instead of becoming owner/repo on GitHub.
    expect(parseSourceArg("../componets")).toHaveProperty("path");
    expect(parseSourceArg("./a/b")).toHaveProperty("path");
  });
});
