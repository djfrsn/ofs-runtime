/**
 * The built CLI (`dist/cli/main.js`) for commands that run no agent turn, plus `ofs doctor`
 * in process. Every run sets OFS_HOME to a temp directory.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  cli,
  fakeDrivers,
  makeRepo,
  personEnv,
  useTemp,
  writeFactory,
  parseJson,
} from "./helpers.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
/**
 * Built into a package folder of its own, because another test file builds `dist/` at the same
 * time. It lives inside node_modules so the dependencies resolve; `schemas` and `package.json`
 * are linked next to its `dist` as in the package.
 */
const PKG = join(REPO, "node_modules", ".cache", "ofs-m5-cli-test");
const OUT = join(PKG, "dist");
const temp = useTemp();

/** The exit status and output of the built `ofs`. */
interface BinRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

function bin(args: string[], home: string, cwd = REPO): BinRun {
  const env = personEnv({ OFS_HOME: home, OFS_HUMAN_NON_INTERACTIVE: "1" });
  const r = spawnSync(process.execPath, [join(OUT, "cli/main.js"), ...args], {
    cwd,
    encoding: "utf8",
    env,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe("ofs (built CLI, no agent turns)", () => {
  beforeAll(() => {
    rmSync(PKG, { recursive: true, force: true });
    mkdirSync(PKG, { recursive: true });
    symlinkSync(join(REPO, "schemas"), join(PKG, "schemas"), "dir");
    symlinkSync(join(REPO, "package.json"), join(PKG, "package.json"));
    execFileSync(
      process.execPath,
      [
        fileURLToPath(
          new URL("../../node_modules/typescript/bin/tsc", import.meta.url),
        ),
        "-p",
        "tsconfig.build.json",
        "--outDir",
        OUT,
      ],
      { cwd: REPO, stdio: "pipe" },
    );
  }, 120_000);

  it("registers, maps, queues, lists and reports exit codes", () => {
    const home = temp("home");
    const factory = writeFactory(temp("factory"), {
      name: "bin-factory",
      repositories: [{ owner: "acme-test", name: "bin" }],
    });
    const repo = makeRepo(
      join(temp("repo"), "bin"),
      "git@github.com:acme-test/bin.git",
    );

    const help = bin(["--help"], home);
    expect(help.status).toBe(0);
    for (const command of [
      "register",
      "unregister",
      "checkout",
      "list",
      "doctor",
      "run",
      "start",
      "inbox",
      "answer",
      "tasks",
      "show",
      "log",
      "cancel",
      "retry",
      "resume",
    ]) {
      expect(help.stdout).toContain(`  ${command} `);
    }
    expect(bin(["nope"], home).status).toBe(2);
    expect(bin(["run"], home).status).toBe(2);

    const registered = bin(["register", factory], home);
    expect(registered.status).toBe(0);
    expect(bin(["checkout", "acme-test/bin", repo], home).stdout).toBe(
      `acme-test/bin -> ${repo}\n`,
    );

    const queued = bin(
      ["run", "queued from the binary", "--detach", "--json"],
      home,
      repo,
    );
    expect(queued.status).toBe(0);
    const task = parseJson(
      z.looseObject({
        task: z.looseObject({
          id: z.string(),
          status: z.string(),
          factory: z.looseObject({ name: z.string() }),
        }),
      }),
      queued.stdout,
    ).task;
    expect([task.status, task.factory.name]).toEqual(["queued", "bin-factory"]);

    const list = parseJson(
      z.array(
        z.looseObject({
          name: z.string(),
          tasks: z.looseObject({ queued: z.number() }),
        }),
      ),
      bin(["list", "--json"], home).stdout,
    );
    expect(list.map((f) => [f.name, f.tasks.queued])).toEqual([
      ["bin-factory", 1],
    ]);
    expect(bin(["inbox"], home).stdout).toBe("no open gates\n");
    const tasks = parseJson(
      z.array(z.looseObject({ id: z.string() })),
      bin(["tasks", "--json"], home, repo).stdout,
    );
    expect(tasks.map((t) => t.id)).toEqual([task.id]);
    expect(bin(["log", task.id], home).stdout).toContain(
      'task created: "queued from the binary"',
    );

    const badGate = bin(["answer", "g-zzzzzz", "approve"], home);
    expect(badGate.status).toBe(2);
    expect(badGate.stderr).toBe(
      "error: no gate g-zzzzzz in any registered factory\n",
    );

    const cancelled = bin(["cancel", task.id], home);
    expect(cancelled.status).toBe(0);
    expect(bin(["resume", task.id], home).status).toBe(1);
    expect(bin(["unregister", "bin-factory"], home).status).toBe(0);
  });
});

describe("ofs doctor", () => {
  it("checks the machine without running any turn", async () => {
    const home = temp("home");
    const factory = writeFactory(temp("factory"), {
      name: "doc-factory",
      repositories: [{ owner: "acme-test", name: "doc" }],
    });
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };
    expect((await cli(["register", factory], opts)).code).toBe(0);

    // `--no-sessions`: the sign-in check would start the real Claude adapter, which these
    // tests never do. It has its own tests, on the mock agent (doctor.test.ts).
    const unmapped = await cli(["doctor", "--no-sessions"], opts);
    expect(unmapped.code).toBe(1);
    expect(unmapped.out).toMatch(/^ok {4}node: v\d+/m);
    expect(unmapped.out).toMatch(/^ok {4}git: git version/m);
    expect(unmapped.out).toMatch(
      /^ok {4}factory doc-factory \(doc-factory-[0-9a-f]{8}\): valid/m,
    );
    expect(unmapped.out).toContain("fail  factory doc-factory");
    expect(unmapped.out).toContain(
      "repository acme-test/doc: no checkout; map it with: ofs checkout acme-test/doc <dir>",
    );
    expect(unmapped.out).toMatch(
      /^ok {4}adapter claude-code: adapter entry found/m,
    );

    // The names a check or an openIf command would be given here, never a value (docs/config.md).
    const lines = unmapped.out.split("\n");
    const heading = lines.indexOf("command environment");
    expect(heading).toBeGreaterThan(0);
    expect(lines[heading + 2]?.trim().split(", ")).toContain("PATH");
    expect(unmapped.out).not.toContain(process.env["PATH"]);

    const repo = makeRepo(
      join(temp("repo"), "doc"),
      "git@github.com:acme-test/doc.git",
    );
    expect((await cli(["checkout", "acme-test/doc", repo], opts)).code).toBe(0);
    const mapped = await cli(["doctor", "--no-sessions", "--json"], opts);
    const report = parseJson(
      z.looseObject({
        ok: z.boolean(),
        checks: z.array(
          z.looseObject({ status: z.string(), check: z.string() }),
        ),
        commandEnv: z.array(z.string()),
      }),
      mapped.out,
    );
    expect(report.checks.filter((c) => c.status === "fail")).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.commandEnv).toContain("PATH");
    expect(report.commandEnv).not.toContain("ANTHROPIC_API_KEY");
    expect(mapped.code).toBe(0);
    // Adapters no factory uses are only warnings when missing.
    for (const c of report.checks.filter(
      (x) => x.check === "adapter codex" || x.check === "adapter opencode",
    )) {
      expect(["ok", "warn"]).toContain(c.status);
    }
    expect(drivers.calls()).toEqual([]);
  });
});
