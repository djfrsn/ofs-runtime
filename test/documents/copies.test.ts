/**
 * The copies of a task's documents in its scratch folder (`src/documents/copies.ts`): what a
 * stage's agent finds there when its turn starts, what the prompt says of it, and what happens to
 * what an agent left in their place. The scripted agent works in a plain folder of a throwaway home.
 */
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { DocumentCandidate } from "../../src/documents/attach.js";
import { replaceFile } from "../../src/documents/copies.js";
import { readAttachments } from "../../src/documents/files.js";
import {
  documentContent,
  storedDocument,
  storedDocuments,
} from "../../src/documents/log.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { TurnRequest } from "../../src/model/types.js";
import { makeFactory, useTempHome } from "../exec/helpers.js";

const ctx = useTempHome();

const DRAWING =
  "﻿<title>The card</title>\r\n<h1>Größe</h1><svg><circle r='4'/></svg>\n";

/** Reads a file as `ofs run --attach` does. */
function attached(name: string, content: string): DocumentCandidate[] {
  writeFileSync(join(ctx.home, name), content);
  const read = readAttachments(ctx.home, [name]);
  if ("problem" in read) throw new Error(read.problem);
  return read.documents;
}

const scratchOf = (turn: TurnRequest): string => {
  if (turn.scratch === undefined) throw new Error("no turn with a scratch");
  return turn.scratch;
};

/** What an agent does in the scratch folder in its turn. */
type Work = (scratch: string, turn: TurnRequest) => void;

/** Runs a task of two stages, `first` and `second`, each with what its agent does. */
async function run(
  documents: DocumentCandidate[],
  first: Work,
  second: Work = () => undefined,
) {
  const factory = makeFactory({
    name: "copies",
    root: join(ctx.home, "checkout"),
    workers: { foreman: { role: "foreman" }, maker: {}, checker: {} },
    blueprint: {
      worker: "foreman",
      start: "first",
      stages: {
        first: {
          worker: "maker",
          to: "second",
          x: { documents: [{ path: "drawing.html" }] },
        },
        second: { worker: "checker", to: "end" },
      },
    },
  });
  const store = Store.open(factory);
  const work = (does: Work) => (turn: TurnRequest) => {
    does(scratchOf(turn), turn);
    return reply.done();
  };
  const agent = new FakeAgent(
    scriptTable([
      { kind: "stage", stage: "first", reply: work(first) },
      { kind: "stage", stage: "second", reply: work(second) },
    ]),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver: agent });
  const task = executor.createTask("Build the card.", { documents });
  const outcome = await executor.run(task.id);
  expect(outcome.status).toBe("completed");
  const failed = store
    .events(task.id)
    .flatMap((e) => (e.type === "document.not_written" ? [e] : []));
  return { store, agent, taskId: task.id, failed };
}

const copyIn = (scratch: string, name = "drawing.html") =>
  join(scratch, "documents", name);

describe("the copies of a task's documents", () => {
  it("are there with the attached file's bytes when a turn starts, and the prompt names them (AC1, AC2)", async () => {
    let bytes: Buffer | undefined;
    let file = "";
    const { agent, failed } = await run(
      attached("drawing.html", DRAWING),
      (scratch) => {
        file = copyIn(scratch);
        bytes = readFileSync(file);
      },
    );
    expect(bytes).toEqual(readFileSync(join(ctx.home, "drawing.html")));
    expect(failed).toEqual([]);
    const prompts = agent.calls.filter((c) => c.kind === "stage");
    expect(prompts).toHaveLength(2);
    for (const { prompt } of prompts)
      expect(prompt).toContain(
        `Name \`drawing.html\`, version 1, an HTML page, as a reader sees it, attached by the person who started the task. The file itself: \`${file}\`.\n\n`,
      );
  });

  it("hold the newest version a stage attached (AC3)", async () => {
    let seen = "";
    const { store, taskId } = await run(
      attached("drawing.html", DRAWING),
      (_, turn) => {
        writeFileSync(join(turn.cwd, "drawing.html"), "<h1>Second</h1>");
      },
      (scratch) => {
        seen = readFileSync(copyIn(scratch), "utf8");
      },
    );
    expect(storedDocument(store, taskId, "drawing.html")?.version).toBe(2);
    expect(seen).toBe("<h1>Second</h1>");
  });

  it("are put back when an agent changed one, and the document stays as it was (AC4)", async () => {
    let seen = "";
    const { store, taskId } = await run(
      attached("drawing.html", DRAWING),
      (scratch) => {
        // Of the same size, so that only the content tells.
        writeFileSync(copyIn(scratch), DRAWING.replace("circle", "square"));
        writeFileSync(copyIn(scratch, "mine.txt"), "kept");
        writeFileSync(copyIn(scratch, ".drawing.html.new"), "kept too");
      },
      (scratch) => {
        seen = readFileSync(copyIn(scratch), "utf8");
        const mine = [".drawing.html.new", "mine.txt"].map((name) =>
          readFileSync(copyIn(scratch, name), "utf8"),
        );
        expect(mine).toEqual(["kept too", "kept"]);
        // Nothing of the runtime's own is left beside the copy.
        expect(readdirSync(join(scratch, "documents")).toSorted()).toEqual([
          ".drawing.html.new",
          "drawing.html",
          "mine.txt",
        ]);
      },
    );
    expect(seen).toBe(DRAWING);
    const [document, ...others] = storedDocuments(store, taskId);
    expect(others).toEqual([]);
    expect(document?.version).toBe(1);
    expect(document && documentContent(store, document)).toBe(DRAWING);
  });

  it("are left alone when they hold the document's content already", async () => {
    const old = new Date("2020-01-01T00:00:00Z");
    let changed = 0;
    await run(
      attached("drawing.html", DRAWING),
      (scratch) => {
        utimesSync(copyIn(scratch), old, old);
      },
      (scratch) => {
        changed = statSync(copyIn(scratch)).mtimeMs;
      },
    );
    expect(changed).toBe(old.getTime());
  });

  it("make no folder and no word in the prompt of a task without documents (AC6)", async () => {
    const there: boolean[] = [];
    const look: Work = (scratch) => {
      there.push(existsSync(join(scratch, "documents")));
    };
    const { agent } = await run([], look, look);
    expect(there).toEqual([false, false]);
    for (const { prompt } of agent.calls) {
      expect(prompt).not.toContain("Documents attached to this task");
      expect(prompt).not.toContain("The file itself");
    }
  });
});

describe("what an agent left in the place of a copy", () => {
  /** A folder outside the scratch folder with a file named like the document. */
  function outside() {
    const dir = join(ctx.home, "outside");
    mkdirSync(dir);
    writeFileSync(join(dir, "drawing.html"), "not the runtime's");
    return {
      dir,
      file: join(dir, "drawing.html"),
      untouched: () => {
        expect(readdirSync(dir)).toEqual(["drawing.html"]);
        expect(readFileSync(join(dir, "drawing.html"), "utf8")).toBe(
          "not the runtime's",
        );
      },
    };
  }

  /** Runs the task with a first agent that leaves something, and checks the second one's copy. */
  async function replaced(leave: Work) {
    let seen = "";
    const result = await run(
      attached("drawing.html", DRAWING),
      leave,
      (scratch) => {
        expect(lstatSync(join(scratch, "documents")).isDirectory()).toBe(true);
        expect(lstatSync(copyIn(scratch)).isFile()).toBe(true);
        seen = readFileSync(copyIn(scratch), "utf8");
      },
    );
    expect(seen).toBe(DRAWING);
    expect(result.failed).toEqual([]);
  }

  it("a link at `documents` is replaced and nothing is written where it leads (AC5)", async () => {
    const other = outside();
    await replaced((scratch) => {
      rmSync(join(scratch, "documents"), { recursive: true });
      symlinkSync(other.dir, join(scratch, "documents"), "junction");
    });
    other.untouched();
  });

  it.skipIf(process.platform === "win32")(
    "a link at a document's name is replaced too (AC5)",
    async () => {
      const other = outside();
      await replaced((scratch) => {
        rmSync(copyIn(scratch));
        symlinkSync(other.file, copyIn(scratch));
      });
      other.untouched();
    },
  );

  it("a hard link at a document's name is replaced, not written through (AC5)", async () => {
    const other = outside();
    await replaced((scratch) => {
      rmSync(copyIn(scratch));
      linkSync(other.file, copyIn(scratch));
    });
    other.untouched();
  });

  it.skipIf(process.platform === "win32")(
    "a link in the place of the scratch folder itself is not written through (AC5)",
    async () => {
      const other = outside();
      const { failed } = await run(
        attached("drawing.html", DRAWING),
        (scratch) => {
          renameSync(scratch, `${scratch}-moved`);
          symlinkSync(other.dir, scratch);
        },
      );
      other.untouched();
      expect(failed.map((e) => e.payload.reason)).toEqual([
        expect.stringContaining("is a link"),
      ]);
    },
  );

  it("a file that has the draft's name already is kept, and the copy is not written", () => {
    const mine = join(ctx.home, ".drawing.html.taken");
    writeFileSync(mine, "kept");
    const file = join(ctx.home, "drawing.html");
    expect(() => {
      replaceFile(file, DRAWING, "taken");
    }).toThrow("EEXIST");
    expect(readFileSync(mine, "utf8")).toBe("kept");
    expect(existsSync(file)).toBe(false);
  });

  it("a folder at a document's name is kept: the log says so, the prompt names no file, the turn runs", async () => {
    const documents = [
      ...attached("drawing.html", DRAWING),
      ...attached("notes.md", "# Notes\n"),
    ];
    let names: string[] = [];
    const { agent, failed } = await run(
      documents,
      (scratch) => {
        rmSync(copyIn(scratch));
        mkdirSync(copyIn(scratch));
        writeFileSync(join(copyIn(scratch), "mine.txt"), "kept");
      },
      (scratch) => {
        names = readdirSync(join(scratch, "documents")).toSorted();
        expect(existsSync(join(copyIn(scratch), "mine.txt"))).toBe(true);
      },
    );
    expect(names).toEqual(["drawing.html", "notes.md"]);
    expect(
      failed.map((e) => [e.stage, e.payload.visit, e.payload.name]),
    ).toEqual([["second", 1, "drawing.html"]]);
    expect(failed[0]?.payload.reason).not.toBe("");
    const prompt = agent.calls.find((c) => c.meta.stage === "second")?.prompt;
    expect(prompt).toContain("Name `drawing.html`, version 1");
    expect(prompt).not.toContain(join("documents", "drawing.html"));
    expect(prompt).toContain(join("documents", "notes.md"));
  });
});
