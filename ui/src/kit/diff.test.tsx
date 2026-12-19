import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { DiffText, diffLines } from "./diff.tsx";

test("a diff with no hunk header is read as one hunk, and a final newline adds no line", () => {
  expect(diffLines("+a\n-b\n c\n\\ No newline at end of file\n")).toEqual([
    { at: 0, kind: "add", text: "+a" },
    { at: 1, kind: "remove", text: "-b" },
    { at: 2, kind: "context", text: " c" },
    { at: 3, kind: "file", text: "\\ No newline at end of file" },
  ]);
  expect(
    diffLines("@@ -1 +1 @@\r\n-x\r\ndiff --git a/y b/y\r\n--- a/y").map(
      (line) => line.kind,
    ),
  ).toEqual(["hunk", "remove", "file", "file"]);
});

test("a diff is text in a named group the keyboard reaches, each line with its kind and its sign", () => {
  const { container } = render(
    <DiffText
      label="Diff of proposal p-1"
      diff={"@@ -1,2 +1,2 @@\n-old <b>line</b>\n+new line\n\n same"}
    />,
  );
  const block = screen.getByRole("group", { name: "Diff of proposal p-1" });
  expect(block.tabIndex).toBe(0);
  const lines = [...block.querySelectorAll('[data-slot="diff-line"]')];
  expect(lines.map((line) => line.getAttribute("data-kind"))).toEqual([
    "hunk",
    "remove",
    "add",
    "context",
    "context",
  ]);
  expect(lines[1]?.textContent).toBe("-old <b>line</b>");
  expect(lines[3]?.textContent).toBe(" ");
  expect(container.querySelector("b")).toBeNull();
  expect(
    container.querySelector('[data-slot="diff-legend"]')?.textContent,
  ).toBe("+ 1 added, - 1 removed: each line keeps its sign.");
});
