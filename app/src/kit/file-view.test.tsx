/** The tree of a factory's files and the text of one: what they say; their look: `test/browser/next/`. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { codeLines, kindOfFile } from "./code-tokens.ts";
import { CodeView, FileFindings, FileTree } from "./file-view.tsx";

afterEach(cleanup);

const tokens = (line: string, kind: "yaml" | "markdown" = "yaml") =>
  codeLines(line, kind)[0]?.map(({ text, token }) => [text, token ?? ""]);

test("a line of YAML: its key, a quoted string, and a comment that is in no string", () => {
  expect(tokens('  name: "a # b" # why')).toEqual([
    ["  ", ""],
    ["name", "key"],
    [": ", ""],
    ['"a # b"', "string"],
    [" ", ""],
    ["# why", "comment"],
  ]);
  expect(tokens("- to: end")).toEqual([
    ["- ", ""],
    ["to", "key"],
    [": end", ""],
  ]);
  expect(tokens("# all of it")).toEqual([["# all of it", "comment"]]);
  expect(tokens("url: http://example.invalid/a#b")).toEqual([
    ["url", "key"],
    [": http://example.invalid/a#b", ""],
  ]);
});

test("a Markdown file: its head is YAML, and after it only headings are told apart", () => {
  const lines = codeLines(
    "---\nx-role: a\n---\n# Title\nname: text\n",
    "markdown",
  );
  expect(lines.map((line) => line.map(({ token }) => token ?? ""))).toEqual([
    ["comment"],
    ["key", ""],
    ["comment"],
    ["heading"],
    [""],
  ]);
  expect(codeLines("# Title\nkey: v", "markdown")[1]).toEqual([
    { text: "key: v" },
  ]);
  expect(codeLines("a: b", "text")).toEqual([[{ text: "a: b" }]]);
  expect(["a.yaml", "a.yml", "a.md", "a.sh"].map(kindOfFile)).toEqual([
    "yaml",
    "yaml",
    "markdown",
    "text",
  ]);
});

test("the text of a file is text: markup in it makes no element", () => {
  render(
    <CodeView
      label="worker.md"
      text={'<img src=x onerror="alert(1)">\n<script>alert(2)</script>'}
      kind="markdown"
      marked={[2]}
    />,
  );
  const view = screen.getByRole("region", { name: "worker.md" });
  expect(view.querySelector("img, script")).toBeNull();
  expect(view.textContent).toContain('<img src=x onerror="alert(1)">');
  const lines = [...view.querySelectorAll(".kit-code-line")];
  expect(lines.map((line) => line.getAttribute("data-marked"))).toEqual([
    null,
    "true",
  ]);
});

test("the tree: folders open and close, a closed one says how many files it holds, a file is picked", () => {
  const picked = vi.fn();
  render(
    <FileTree
      label="Repository files"
      names={["factory.yaml", "workers/a/worker.md", "workers/b/worker.md"]}
      current="workers/a/worker.md"
      onPick={picked}
      closed={["workers/b"]}
    />,
  );
  const tree = screen.getByRole("navigation", { name: "Repository files" });
  const names = () =>
    [...tree.querySelectorAll("button")].map((row) => row.textContent);
  expect(names()).toEqual([
    "factory.yaml",
    "workers",
    "a",
    "worker.md",
    "b1 file",
  ]);
  expect(
    tree.querySelector('[aria-current="true"]')?.getAttribute("title"),
  ).toBe("workers/a/worker.md");
  fireEvent.click(screen.getByRole("button", { name: "workers" }));
  expect(names()).toEqual(["factory.yaml", "workers2 files"]);
  expect(
    screen
      .getByRole("button", { name: /workers/ })
      .getAttribute("aria-expanded"),
  ).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "factory.yaml" }));
  expect(picked).toHaveBeenCalledWith("factory.yaml");
});

test("a finding says how grave it is, and its way to the line is off", () => {
  render(
    <FileFindings
      findings={[
        {
          id: "1",
          grave: true,
          where: "factory.yaml /a",
          message: "wrong",
          code: "c",
        },
      ]}
    />,
  );
  const row = screen.getByRole("listitem");
  expect(row.textContent).toBe(
    "Error: factory.yaml /awrong cGo to line: factory.yaml /a",
  );
  expect(
    screen
      .getByRole("button", { name: /Go to line/ })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});
