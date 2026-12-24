/**
 * `x-ofs.documents` on a leaf stage (`src/documents/stage.ts`): what the runtime reads when the
 * stage completes, what it logs for a file that is not there, and what fails the stage's attempt.
 * Every test uses a throwaway `$OFS_HOME` and a folder of its own for the stage.
 */
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectStageDocuments,
  stageDocumentRefs,
  type StageDocumentsResult,
} from "../../src/documents/stage.js";
import { documentsLeftOut, storedDocuments } from "../../src/documents/log.js";
import { newEvent } from "../../src/exec/events.js";
import type { Store } from "../../src/exec/store.js";
import type { Json, Stage } from "../../src/model/types.js";
import { useDocumentStore, type DocumentHome } from "./helpers.js";

/** A leaf stage carrying `x-ofs`, as the resolver hands one to the executor. */
function stage(x: Json): Stage {
  return {
    kind: "leaf",
    name: "design",
    worker: "designer",
    prompt: "Write the design.",
    gates: [],
    to: [],
    ext: { "x-ofs": x },
  };
}

const documents = (list: Json): Stage => stage({ documents: list });

/** The folder the stage works in, inside the test's own home. */
const workFolder = (home: DocumentHome): string => {
  const cwd = join(home.home(), "work");
  mkdirSync(cwd, { recursive: true });
  return cwd;
};

/** Writes a file of the stage's folder. */
function writeIn(cwd: string, rel: string, text: string): void {
  const file = join(cwd, rel);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
}

/** Collects the documents of one visit of the stage, as the executor does. */
function collectIn(
  store: Store,
  cwd: string,
  list: Json,
  visit = 1,
  taskId = "t-a",
): StageDocumentsResult {
  return collectStageDocuments({
    store,
    taskId,
    stage: documents(list),
    visit,
    cwd,
    context: { runId: `${taskId}/root`, stage: "design" },
  });
}

describe("stageDocumentRefs", () => {
  it("reads the list, and nothing when the stage declares none", () => {
    expect(stageDocumentRefs(stage({}))).toEqual([]);
    expect(stageDocumentRefs(stage("not an object"))).toEqual([]);
    expect(stageDocumentRefs(documents("not a list"))).toEqual([]);
    expect(
      stageDocumentRefs(
        documents([
          { path: "design.html" },
          { path: "docs/notes.md", name: "notes.md" },
          { path: "ignored.md", name: "" },
          { name: "no path" },
          "not an object",
        ]),
      ),
    ).toEqual([
      { path: "design.html" },
      { path: "docs/notes.md", name: "notes.md" },
      { path: "ignored.md" },
    ]);
  });
});

describe("collectStageDocuments: what it attaches", () => {
  const home = useDocumentStore("doc-stage");
  const open = (): Store => home.open();
  const write = (rel: string, text: string): void =>
    writeIn(workFolder(home), rel, text);
  const collect = (list: Json, visit = 1, taskId = "t-a") =>
    collectIn(open(), workFolder(home), list, visit, taskId);

  it("returns nothing for a stage that declares no document", () => {
    expect(
      collectStageDocuments({
        store: open(),
        taskId: "t-a",
        stage: stage({}),
        visit: 1,
        cwd: workFolder(home),
      }),
    ).toEqual({ events: [] });
  });

  it("attaches each file, under the declared name or the file's", () => {
    write("design.html", "<title>The design</title><h1>Hi</h1>");
    write("docs/notes.md", "# Notes\n");
    const result = collect([
      { path: "design.html" },
      { path: "docs/notes.md", name: "open-questions.md" },
    ]);
    expect(result.failed).toBeUndefined();
    open().append("t-a", result.events, { runId: "t-a/root" });
    expect(
      storedDocuments(open(), "t-a").map((d) => [
        d.name,
        d.title,
        d.kind,
        d.by,
      ]),
    ).toEqual([
      [
        "design.html",
        "The design",
        "html",
        { kind: "stage", stage: "design", visit: 1 },
      ],
      [
        "open-questions.md",
        "Notes",
        "markdown",
        { kind: "stage", stage: "design", visit: 1 },
      ],
    ]);
  });

  it("logs a file that is not there and attaches the rest", () => {
    write("design.html", "<title>One</title>");
    const result = collect([
      { path: "design.html" },
      { path: "docs/missing.md" },
    ]);
    expect(result.failed).toBeUndefined();
    const notFound = result.events.filter(
      (e) => e.type === "document.not_found",
    );
    expect(notFound).toHaveLength(1);
    expect(
      notFound[0]?.type === "document.not_found" ? notFound[0].payload : null,
    ).toEqual({ visit: 1, paths: ["docs/missing.md"] });
    expect(
      result.events.filter((e) => e.type === "document.attached"),
    ).toHaveLength(1);
  });

  it("logs nothing but the not-found event when no listed file is there", () => {
    const result = collect([{ path: "design.html" }]);
    expect(result.failed).toBeUndefined();
    expect(result.events.map((e) => e.type)).toEqual(["document.not_found"]);
  });

  it("adds a version when a later visit attaches the same name again", () => {
    write("design.html", "<title>One</title>");
    const first = collect([{ path: "design.html" }]);
    open().append("t-b", first.events, { runId: "t-b/root" });
    write("design.html", "<title>Two</title>");
    const second = collect([{ path: "design.html" }], 2, "t-b");
    open().append("t-b", second.events, { runId: "t-b/root" });
    const latest = storedDocuments(open(), "t-b");
    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({
      version: 2,
      title: "Two",
      by: { kind: "stage", stage: "design", visit: 2 },
    });
  });
});

describe("documentsLeftOut: what a person is shown as missing", () => {
  const home = useDocumentStore("doc-left-out");

  /** One finished visit of a stage: its documents and, for a command stage, the command's end. */
  function visited(visit: number, command: boolean): void {
    const store = home.open();
    const context = { runId: "t-a/root", stage: "design" };
    const list = { documents: [{ path: "design.html" }] };
    const run = { run: { shell: "sh", command: "true" } };
    const { events } = collectStageDocuments({
      store,
      taskId: "t-a",
      stage: stage(command ? { ...list, ...run } : list),
      visit,
      cwd: workFolder(home),
      context,
    });
    const ended = newEvent("command.ended", {
      visit,
      exitCode: 0,
      timedOut: false,
      durationMs: 1,
      result: "success",
      output: store.putText(""),
    });
    store.append("t-a", command ? [ended, ...events] : events, context);
  }

  it("says a command stage's missing file until a later visit attaches it", () => {
    visited(1, true);
    expect(documentsLeftOut(home.open(), "t-a")).toMatchObject([
      { stage: "design", visit: 1, path: "design.html" },
    ]);
    writeIn(workFolder(home), "design.html", "<title>One</title>");
    visited(2, true);
    expect(documentsLeftOut(home.open(), "t-a")).toEqual([]);
  });

  it("says nothing of an agent's stage, which may have had nothing to write", () => {
    visited(1, false);
    expect(documentsLeftOut(home.open(), "t-a")).toEqual([]);
  });
});

describe("collectStageDocuments: what fails the stage's attempt", () => {
  const home = useDocumentStore("doc-stage-refused");
  const open = (): Store => home.open();
  const write = (rel: string, text: string): void =>
    writeIn(workFolder(home), rel, text);
  const collect = (list: Json, visit = 1, taskId = "t-a") =>
    collectIn(open(), workFolder(home), list, visit, taskId);

  it("takes the kind from the file, whatever name the document is given", () => {
    write("design.html", "<title>The design</title><h1>Hi</h1>");
    write("notes.md", "# Notes\n");
    const result = collect([
      { path: "design.html", name: "design" },
      { path: "notes.md", name: "notes.html" },
    ]);
    expect(result.failed).toBeUndefined();
    open().append("t-a", result.events, { runId: "t-a/root" });
    expect(
      storedDocuments(open(), "t-a").map((d) => [d.name, d.title, d.kind]),
    ).toEqual([
      ["design", "The design", "html"],
      ["notes.html", "Notes", "markdown"],
    ]);
  });

  it("refuses a file of another kind under a name that looks allowed", () => {
    write("design.pdf", "%PDF");
    const result = collect([{ path: "design.pdf", name: "design.html" }]);
    expect(result.failed).toContain("design.pdf");
    expect(result.events).toEqual([]);
  });

  it("refuses a kind the runtime does not accept, and says the rule", () => {
    write("design.pdf", "%PDF");
    const result = collect([{ path: "design.pdf" }]);
    expect(result.failed).toContain("design.pdf");
    expect(result.failed).toContain(".html, .htm, .md, .txt");
    expect(result.events).toEqual([]);
  });

  it("refuses a file over the size, before it is read", () => {
    write("big.md", "x".repeat(2 * 1024 * 1024 + 1));
    const result = collect([{ path: "big.md" }]);
    expect(result.failed).toContain("big.md is 2097153 bytes");
    expect(result.failed).toContain("Write a shorter one");
  });

  it("refuses a path that leaves the folder, or is not a file", () => {
    const cwd = workFolder(home);
    write("design.html", "<title>One</title>");
    write("docs/design.html", "<title>Deeper</title>");
    expect(collect([{ path: "../design.html" }]).failed).toContain(
      "holds a `..` segment",
    );
    // A `..` segment that cancels out is refused too: the rule is on the path as written.
    const back = collect([{ path: "docs/../design.html" }]);
    expect(back.failed).toContain("holds a `..` segment");
    expect(back.failed).toContain(
      "a path names a file inside the folder the stage works in",
    );
    expect(back.events).toEqual([]);
    expect(collect([{ path: "docs\\..\\design.html" }]).failed).toContain(
      "holds a `..` segment",
    );
    expect(collect([{ path: join(cwd, "design.html") }]).failed).toContain(
      "is an absolute path",
    );
    mkdirSync(join(cwd, "a-folder.md"), { recursive: true });
    expect(collect([{ path: "a-folder.md" }]).failed).toContain(
      "not a regular file",
    );
  });

  // Making a symlink needs a privilege on Windows that a test process may not have.
  it.skipIf(process.platform === "win32")(
    "refuses a symlink of its folder that reaches a file outside it",
    () => {
      const cwd = workFolder(home);
      const secret = join(home.home(), "credentials.md");
      writeFileSync(secret, "# Secret\n\nnot the stage's to attach\n");
      symlinkSync(secret, join(cwd, "design.md"));
      symlinkSync(home.home(), join(cwd, "up"));
      // The link as written is inside the folder; what it reaches is not.
      expect(collect([{ path: "design.md" }]).failed).toContain(
        "reaches a file outside that folder",
      );
      expect(collect([{ path: "up/credentials.md" }]).failed).toContain(
        "reaches a file outside that folder",
      );
      expect(collect([{ path: "design.md" }]).events).toEqual([]);
    },
  );

  it.skipIf(process.platform === "win32")(
    "reads a symlink that stays inside the folder",
    () => {
      const cwd = workFolder(home);
      write("docs/design.md", "# The design\n");
      symlinkSync(join(cwd, "docs", "design.md"), join(cwd, "design.md"));
      const result = collect([{ path: "design.md" }]);
      expect(result.failed).toBeUndefined();
      expect(
        result.events.filter((e) => e.type === "document.attached"),
      ).toHaveLength(1);
    },
  );

  it("keeps the not-found event of a batch that then failed", () => {
    write("design.pdf", "%PDF");
    const result = collect([{ path: "gone.md" }, { path: "design.pdf" }]);
    expect(result.failed).toContain("design.pdf");
    expect(result.events.map((e) => e.type)).toEqual(["document.not_found"]);
  });

  it("refuses a batch that would take the task over 8 MiB of documents", () => {
    write("a.md", "x".repeat(2 * 1024 * 1024));
    for (let i = 0; i < 4; i += 1) {
      const result = collect([{ path: "a.md" }], i + 1, "t-c");
      open().append("t-c", result.events, { runId: "t-c/root" });
      expect(result.failed, `visit ${i + 1}`).toBeUndefined();
    }
    expect(collect([{ path: "a.md" }], 5, "t-c").failed).toContain(
      "at most 8 MiB together",
    );
  });
});
