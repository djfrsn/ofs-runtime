/**
 * Documents a person attaches: `ofs run --attach <file>`, what `ofs show` lists and what
 * `ofs document` writes. The rules are checked before the task exists, so a file that breaks one
 * leaves no task behind.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  cli,
  fakeDrivers,
  makeRepo,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const SPEC = [
  "<!doctype html>",
  "<title>The gift message spec</title>",
  "<h1>Gift message</h1>",
  "<p>At most 200 characters.</p>",
].join("\n");

async function setup() {
  const home = temp("home");
  const factory = writeFactory(join(temp("factory"), "f"), {
    name: "attach-factory",
    repositories: [{ owner: "example", name: "app" }],
  });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/app.git",
  );
  const files = temp("files");
  writeFileSync(join(files, "spec.html"), SPEC);
  writeFileSync(join(files, "notes.md"), "# Open questions\n\nNone yet.\n");
  writeFileSync(join(files, "design.pdf"), "%PDF-1.7\n");
  writeFileSync(join(files, "empty.txt"), "");
  const drivers = fakeDrivers(sampleRules());
  const registered = await cli(
    ["register", factory, "--checkout", `example/app=${repo}`],
    { home },
  );
  expect(registered.code, registered.err).toBe(0);
  return {
    home,
    files,
    opts: {
      home,
      cwd: files,
      driverFactory: drivers.factory,
      env: { OFS_ACTOR: "alex" },
    },
  };
}

describe("ofs run --attach", () => {
  it("attaches each file, lists it in ofs show and writes it with ofs document", async () => {
    const { home, files, opts } = await setup();
    const run = await cli(
      [
        "run",
        "Build the gift message field",
        "--attach",
        "spec.html",
        "--attach",
        "notes.md",
        "--factory",
        "attach-factory",
        "--detach",
      ],
      opts,
    );
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);

    const shown = await cli(["show", taskId], { home });
    expect(shown.out).toContain("documents:");
    expect(shown.out).toContain(
      `spec.html (html, ${Buffer.byteLength(SPEC, "utf8")} bytes, version 1, by alex (person) via cli): The gift message spec`,
    );
    expect(shown.out).toContain("notes.md (markdown,");
    expect(shown.out).toContain("by alex (person) via cli): Open questions");

    const written = await cli(["document", taskId, "spec.html"], { home });
    expect(written.code).toBe(0);
    expect(written.out).toBe(SPEC);

    const out = join(files, "out", "copy.html");
    const toFile = await cli(["document", taskId, "spec.html", "--out", out], {
      home,
      cwd: files,
    });
    expect(toFile.code).toBe(0);
    expect(toFile.out).toContain("spec.html version 1 (html,");
    expect(readFileSync(out, "utf8")).toBe(SPEC);

    // The tables and the log still agree: documents add no cache of their own.
    const verified = await cli(["verify", taskId], { home });
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("takes an empty file: the rules are the kind, the name and the size", async () => {
    const { home, opts } = await setup();
    const run = await cli(
      [
        "run",
        "Build it",
        "--attach",
        "empty.txt",
        "--factory",
        "attach-factory",
        "--detach",
      ],
      opts,
    );
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const shown = await cli(["show", taskId], { home });
    expect(shown.out).toContain(
      "empty.txt (text, 0 bytes, version 1, by alex (person) via cli): empty.txt",
    );
    const written = await cli(["document", taskId, "empty.txt"], { home });
    expect(written.code).toBe(0);
    expect(written.out).toBe("");
  });

  it("refuses a kind it does not accept, before the task exists", async () => {
    const { home, opts } = await setup();
    const run = await cli(
      [
        "run",
        "Build it",
        "--attach",
        "design.pdf",
        "--factory",
        "attach-factory",
        "--detach",
      ],
      opts,
    );
    expect(run.code).toBe(2);
    expect(run.err).toContain("error: --attach design.pdf:");
    expect(run.err).toContain(".html, .htm, .md, .txt");
    const tasks = await cli(["tasks", "--json"], { home });
    expect(tasks.out).toContain("[]");
  });

  it("names a file that is not there, and one that is not a regular file", async () => {
    const { files, opts } = await setup();
    // The second cannot even be looked up: its name is longer than a file system takes.
    for (const name of ["nosuch.md", `${"x".repeat(300)}.md`]) {
      const missing = await cli(
        [
          "run",
          "Build it",
          "--attach",
          name,
          "--factory",
          "attach-factory",
          "--detach",
        ],
        opts,
      );
      expect(missing.code).toBe(2);
      expect(missing.err).toContain(`error: --attach ${name}: no such file`);
    }
    mkdirSync(join(files, "a-folder.md"));
    const folder = await cli(
      [
        "run",
        "Build it",
        "--attach",
        "a-folder.md",
        "--factory",
        "attach-factory",
        "--detach",
      ],
      opts,
    );
    expect(folder.code).toBe(2);
    expect(folder.err).toContain("a-folder.md: not a regular file");
  });

  it("refuses the same name twice in one run", async () => {
    const { files, opts } = await setup();
    mkdirSync(join(files, "other"));
    writeFileSync(join(files, "other", "notes.md"), "# Another\n");
    const run = await cli(
      [
        "run",
        "Build it",
        "--attach",
        "notes.md",
        "--attach",
        "other/notes.md",
        "--factory",
        "attach-factory",
        "--detach",
      ],
      opts,
    );
    expect(run.code).toBe(2);
    expect(run.err).toContain('"notes.md" is given twice');
  });
});

describe("ofs document", () => {
  it("says which documents a task has when the name or the version is unknown", async () => {
    const { home, opts } = await setup();
    const run = await cli(
      [
        "run",
        "Build it",
        "--attach",
        "notes.md",
        "--factory",
        "attach-factory",
        "--detach",
      ],
      opts,
    );
    const taskId = taskIdFrom(run.out);
    const unknown = await cli(["document", taskId, "nosuch.md"], { home });
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('has no document "nosuch.md"');
    expect(unknown.err).toContain("it has: notes.md");
    const version = await cli(
      ["document", taskId, "notes.md", "--version", "4"],
      { home },
    );
    expect(version.code).toBe(2);
    expect(version.err).toContain("with version 4");
    const bad = await cli(["document", taskId, "notes.md", "--version", "x"], {
      home,
    });
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("--version must be a version number");
  });

  it("runs inside an agent session: it reads and changes nothing", async () => {
    const { home, opts } = await setup();
    const run = await cli(
      [
        "run",
        "Build it",
        "--attach",
        "notes.md",
        "--factory",
        "attach-factory",
        "--detach",
      ],
      opts,
    );
    const taskId = taskIdFrom(run.out);
    const out = await cli(["document", taskId, "notes.md"], {
      home,
      env: { OFS_AGENT_SESSION: "1" },
      interactive: false,
    });
    expect(out.code, out.err).toBe(0);
    expect(out.out).toContain("# Open questions");
  });

  it("says that a task with no document has none", async () => {
    const { home, opts } = await setup();
    const run = await cli(
      ["run", "Build it", "--factory", "attach-factory", "--detach"],
      opts,
    );
    const taskId = taskIdFrom(run.out);
    const none = await cli(["document", taskId, "notes.md"], { home });
    expect(none.code).toBe(2);
    expect(none.err).toContain("it has no documents");
  });
});
