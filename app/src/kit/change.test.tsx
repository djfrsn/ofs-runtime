/**
 * The colours of a diff's words: that they come after the text and change nothing of it, that each
 * side of a hunk is read by itself, and what stays plain. Their look: `test/browser/next/`.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import {
  type ChangeFile,
  ChangeFiles,
  ChangeLines,
  MOST_LINES,
} from "./change.tsx";
import { highlight, load, LONGEST_LINE } from "./highlighter.ts";
import { languageOf } from "./syntax.ts";

afterEach(cleanup);

/** A file whose one hunk is `rows`, each after its mark. */
function fileOf(name: string, ...rows: readonly string[]): ChangeFile {
  const kinds = { "-": "removed", "+": "added" } as const;
  return {
    name,
    change: "changed",
    added: 0,
    removed: 0,
    hunks: [
      {
        header: "@@ -1 +1 @@",
        lines: rows.map((row, at) => ({
          kind: row[0] === "-" || row[0] === "+" ? kinds[row[0]] : "same",
          before: row[0] === "+" ? undefined : at + 1,
          after: row[0] === "-" ? undefined : at + 1,
          text: row.slice(1),
        })),
      },
    ],
  };
}

const show = (...files: readonly ChangeFile[]) =>
  render(<ChangeFiles label="The change" files={files} />);

const coloured = () => document.querySelectorAll("[data-token]").length;
const colours = () => waitFor(() => expect(coloured()).toBeGreaterThan(0));

/** Each coloured stretch of the row that holds `text`, with its colour. */
const tokensOf = (text: string) =>
  [
    ...(screen
      .getAllByRole("row")
      .find((row) => row.textContent.includes(text))
      ?.querySelectorAll("[data-token]") ?? []),
  ].map((piece) => [piece.textContent, piece.getAttribute("data-token")]);

/** The words of each cell, row by row. */
const said = () =>
  screen
    .getAllByRole("row")
    .map((row) =>
      [...row.querySelectorAll('[role="cell"]')].map(
        (cell) => cell.textContent,
      ),
    );

/** The highlighter is here, and what waited for it had its turn. */
async function settle() {
  await import("./highlighter.ts");
  await new Promise((done) => {
    setTimeout(done, 50);
  });
}

test("the text is there at once, and the colours change no word of it, nor what is read aloud", async () => {
  show(
    fileOf(
      "a.ts",
      " // why",
      '-const a = "1";',
      "+const a = 2;\r",
      "+",
      "+\t<b>x</b>",
    ),
  );
  const plain = said();
  expect(coloured()).toBe(0);
  expect(plain[2]?.at(-1)).toBe('taken away: const a = "1";');
  expect(plain[5]?.at(-1)).toBe("put in: \t<b>x</b>");
  await colours();
  expect(said()).toEqual(plain);
  expect(document.querySelector("b")).toBeNull();
  expect(tokensOf("// why")).toEqual([["// why", "comment"]]);
  expect(tokensOf('"1"')).toContainEqual(['"1"', "string"]);
});

test("a comment over several lines is one, and one side of a hunk does not reach into the other", async () => {
  show(
    fileOf(
      "a.ts",
      "-/* begins",
      "-   const old = 1;",
      "-   ends */",
      "+const text = `begins",
      "+   const inside = 1;",
      "+   ends`;",
      " const after = null;",
    ),
  );
  await colours();
  expect(tokensOf("const old")).toEqual([["   const old = 1;", "comment"]]);
  expect(tokensOf("const inside")).toEqual([
    ["   const inside = 1;", "string"],
  ]);
  expect(tokensOf("const after")).toContainEqual(["const", "key"]);
});

test("Markdown and YAML have their colours, each file by its name", async () => {
  show(
    fileOf("worker.md", "+# Title", "+Run `npm test`."),
    fileOf("factory.yml", '-name: "a" # why'),
    fileOf("notes.txt", '+name: "b"'),
  );
  await colours();
  expect(tokensOf("Title")).toEqual([["# Title", "strong"]]);
  expect(tokensOf("npm test")).toEqual([["`npm test`", "string"]]);
  expect(tokensOf('"a"').map(([, token]) => token)).toEqual([
    "key",
    "string",
    "comment",
  ]);
  expect(tokensOf('"b"')).toEqual([]);
});

test("the language is the end of the name; a file without one the highlighter has is plain", async () => {
  expect(
    ["a.b.ts", "x/A.MD", ".prettierrc.json", "run.sh", "a.tsx", "a.jsx"].map(
      languageOf,
    ),
  ).toEqual(["typescript", "markdown", "json", "shellscript", "tsx", "tsx"]);
  expect(
    ["a.bin", "LICENSE", "ts", "a.ts.orig", "md/x"].map(languageOf),
  ).toEqual(Array.from({ length: 5 }));
  expect(
    ["Dockerfile", "deploy/Dockerfile.dev", "Makefile", "makefile.ts"].map(
      languageOf,
    ),
  ).toEqual(["docker", "docker", "make", "typescript"]);
  show(fileOf("LICENSE", "+const a = 1;"));
  await settle();
  expect(coloured()).toBe(0);
});

test("a file of TSX brings its own grammar, and a change that turns to one keeps its colours", async () => {
  expect(highlight(["<b />"], "tsx")).toBeUndefined();
  const script = fileOf("a.ts", "+const a = 1;");
  const { rerender } = show(script);
  await colours();
  rerender(
    <ChangeFiles
      label="The change"
      files={[script, fileOf("b.jsx", '+<Card title="b">{of}</Card>')]}
    />,
  );
  expect(tokensOf("const a")).toContainEqual(["const", "key"]);
  await waitFor(() =>
    expect(tokensOf("Card title")).toContainEqual(['"b"', "string"]),
  );
  // Asked for again, it is there.
  await load(["tsx"]);
  expect(highlight(["<b />"], "tsx")).toBeDefined();
});

test.each([
  ["a.py", "def greet(name):", "def"],
  ["a.go", "func main() {}", "func"],
  ["a.rs", "fn main() {}", "fn"],
  ["a.java", "public class A {}", "class"],
  ["a.cs", "public class A {}", "class"],
  ["a.rb", "def greet", "def"],
  ["a.php", "<?php return 1;", "return"],
  ["a.swift", "func greet() {}", "func"],
  ["a.kt", "fun main() {}", "fun"],
  ["a.sql", "SELECT 1;", "SELECT"],
  ["a.c", "return 1;", "return"],
  ["a.cpp", "return 1;", "return"],
  ["a.scala", "def a = 1", "def"],
  ["a.dart", "return 1;", "return"],
  ["a.ex", "def greet do", "def"],
  ["a.lua", "return 1", "return"],
  ["a.ps1", "return 1", "return"],
  ["a.proto", 'syntax = "proto3";', "syntax"],
  ["Dockerfile", "FROM node", "FROM"],
])("%s has its colours: %s", async (name, line, word) => {
  const language = languageOf(name);
  if (language === undefined) throw new Error(`${name} has no language`);
  await load([language]);
  expect(highlight([line], language)?.[0]).toContainEqual(
    expect.objectContaining({
      text: expect.stringContaining(word),
      token: "key",
    }),
  );
});

test.each([
  ["a.html", '<p id="b">'],
  ["a.css", "p { color: red; }"],
  ["a.scss", "$a: 1px;"],
  ["a.toml", 'a = "b"'],
  ["a.tf", 'a = "b"'],
  ["a.xml", '<a b="c" />'],
  ["a.vue", '<template><p id="b" /></template>'],
  ["a.svelte", '<p id="b" />'],
  ["a.graphql", "query { a(b: 1) }"],
  ["a.razor", "@code { return; }"],
  ["Makefile", "all: # why"],
  ["a.json", '{ "verdict": "approved", "of": 2 }'],
  ["a.sh", 'npm run check && echo "ok"'],
])("%s has colours", async (name, line) => {
  const language = languageOf(name);
  if (language === undefined) throw new Error(`${name} has no language`);
  await load([language]);
  const pieces = highlight([line], language)?.[0] ?? [];
  expect(pieces.map(({ text }) => text).join("")).toBe(line);
  expect(pieces.some(({ token }) => token !== undefined)).toBe(true);
});

test("a line of a diff has the colour of what it does", () => {
  const lines = highlight(["@@ -1 +1 @@", "-const a = 1;", "+let a;"], "diff");
  expect(lines?.slice(1).map(([piece]) => piece?.token)).toEqual([
    "removed",
    "added",
  ]);
});

test("a very long line is plain, and the lines after it keep their colours", () => {
  const long = `const a = "${"x".repeat(LONGEST_LINE)}";`;
  const [first, second] = highlight([long, "const b = 1;"], "typescript") ?? [];
  expect(first).toEqual([{ from: 0, text: long }]);
  expect(second?.[0]).toEqual({ from: 0, text: "const", token: "key" });
  const [under] =
    highlight([long.slice(0, LONGEST_LINE - 1)], "typescript") ?? [];
  expect(under?.length).toBeGreaterThan(1);
});

test("a change with very many lines is plain, all of it, and one line fewer is not", async () => {
  const rows = Array.from({ length: MOST_LINES }, () => "+a: 1");
  const { unmount } = show(
    fileOf("a.yaml", ...rows),
    fileOf("b.yaml", "+b: 1"),
  );
  await settle();
  expect(coloured()).toBe(0);
  unmount();
  const short = [fileOf("a.yaml", ...rows.slice(1)), fileOf("b.yaml", "+b: 1")];
  const { rerender } = show(...short);
  await colours();
  // One that grows past the bound loses them, though the highlighter is here.
  rerender(
    <ChangeFiles
      label="The change"
      files={[...short, fileOf("c.yaml", "+c: 1")]}
    />,
  );
  expect(coloured()).toBe(0);
});

test("the lines of one file: plain where its language is not known, and past the most lines of a place", async () => {
  const text = "const at = 'here';";
  const { hunks } = fileOf(
    "long.ts",
    ...Array.from({ length: MOST_LINES + 1 }, () => `+${text}`),
  );
  render(
    <>
      <ChangeLines name="notes.unknown" hunks={fileOf("", `+${text}`).hunks} />
      <ChangeLines name="long.ts" hunks={hunks} />
    </>,
  );
  await colours();
  const [unknown, long] = screen.getAllByRole("table");
  expect(unknown?.textContent).toContain(text);
  expect(unknown?.querySelector("[data-token]")).toBeNull();
  const lines = long?.querySelectorAll(".kit-change-text") ?? [];
  // The first is the row over them.
  expect(lines[MOST_LINES]?.querySelector("[data-token]")).not.toBeNull();
  expect(lines[MOST_LINES + 1]?.textContent).toContain(text);
  expect(lines[MOST_LINES + 1]?.querySelector("[data-token]")).toBeNull();
});
