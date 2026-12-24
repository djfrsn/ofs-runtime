/** The files of New task: which are kept, under which name, and what is said of the others. */
import { expect, test } from "vitest";
import { documentsProblem } from "../../../../src/documents/attach.ts";
import {
  DOCUMENT_EXTENSIONS,
  DOCUMENT_NAME,
  MAX_DOCUMENT_BYTES,
  MAX_TASK_DOCUMENT_BYTES,
} from "../../../../src/documents/types.ts";
import {
  type Chosen,
  DOCUMENT_ENDINGS,
  documentName,
  MOST_BYTES,
  MOST_BYTES_TOGETHER,
  withFiles,
} from "./attach.ts";

const file = (name: string, content = name): Chosen => ({
  name,
  size: content.length,
  text: () => Promise.resolve(content),
});

test("the page's rules are the runtime's", () => {
  expect(DOCUMENT_ENDINGS.join(", ")).toBe(DOCUMENT_EXTENSIONS);
  expect(MOST_BYTES).toBe(MAX_DOCUMENT_BYTES);
  expect(MOST_BYTES_TOGETHER).toBe(MAX_TASK_DOCUMENT_BYTES);
});

test.each([
  ["design.html", "design.html"],
  ["My notes (2).md", "My-notes-2.md"],
  ["Übersicht.MD", "Ubersicht.md"],
  ["日本語.txt", "document.txt"],
  [".md", "document.md"],
  [`${"a".repeat(300)}.md`, `${"a".repeat(100)}.md`],
])("the file %s is the document %s, which the runtime takes", (from, to) => {
  expect(documentName(from)).toBe(to);
  expect(to).toMatch(DOCUMENT_NAME);
});

test("files are kept in their order with their text; two of one name each keep their own", async () => {
  const first = await withFiles([], [file("a.md"), file("notes.md", "one")]);
  const { attached, refused } = await withFiles(first.attached, [
    file("notes.md", "two"),
    file("notes.md", "three"),
  ]);
  expect(refused).toEqual([]);
  expect(attached).toEqual([
    { name: "a.md", content: "a.md" },
    { name: "notes.md", content: "one" },
    { name: "notes-2.md", content: "two" },
    { name: "notes-3.md", content: "three" },
  ]);
  expect(
    documentsProblem(attached.map((one) => ({ ...one, source: one.name }))),
  ).toBeUndefined();
});

test("a file that cannot be a document is left out with the reason, and the others are kept", async () => {
  const large = file("large.md", "x".repeat(MOST_BYTES + 1));
  // Two bytes a letter: small by its letters, too large by its bytes.
  const wide = { ...file("wide.md", "é".repeat(MOST_BYTES / 2 + 1)), size: 1 };
  const gone: Chosen = {
    ...file("gone.md"),
    text: () => Promise.reject(new Error("no such file")),
  };
  const { attached, refused } = await withFiles(
    [{ name: "same.md", content: "same.md" }],
    [file("photo.png"), large, wide, gone, file("same.md"), file("kept.txt")],
  );
  expect(attached.map(({ name }) => name)).toEqual(["same.md", "kept.txt"]);
  expect(refused.map(({ file: name, reason }) => [name, reason])).toEqual([
    ["photo.png", "A document is an .html, .htm, .md or .txt file."],
    ["large.md", "A document has at most 2 MiB."],
    ["wide.md", "A document has at most 2 MiB."],
    ["gone.md", "It could not be read."],
    ["same.md", "It is attached already."],
  ]);
});

test("the documents of one task have a limit together", async () => {
  const full = "x".repeat(MOST_BYTES);
  const { attached, refused } = await withFiles(
    [],
    ["a.md", "b.md", "c.md", "d.md", "e.md"].map((name) => file(name, full)),
  );
  expect(attached).toHaveLength(4);
  expect(refused).toEqual([
    {
      file: "e.md",
      reason: "The documents of one task have at most 8 MiB together.",
    },
  ]);
});
