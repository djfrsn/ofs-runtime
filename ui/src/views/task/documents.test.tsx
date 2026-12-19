/**
 * The Documents block of the task page: what it lists, that an HTML document is shown in a frame
 * with an empty `sandbox` attribute and no `allow-scripts`, and that Markdown is read as text and
 * shown preformatted by the page.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import type { TaskDocumentView } from "../../../../src/ui/server/api-types.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { type FakeAnswer, fakeServices, text } from "../../testing/fakes.ts";
import { Documents } from "./documents.tsx";
import { TASK } from "./test-data.ts";

const DESIGN: TaskDocumentView = {
  name: "design.html",
  title: "Gift message field",
  kind: "html",
  size: 412,
  version: 2,
  by: { kind: "stage", stage: "plan", visit: 1 },
  at: "2026-03-08T08:15:11.000Z",
};

const NOTES: TaskDocumentView = {
  name: "notes.md",
  title: "Open questions",
  kind: "markdown",
  size: 96,
  version: 1,
  by: { kind: "person" },
  at: "2026-03-08T08:15:01.000Z",
};

function show(
  documents: readonly TaskDocumentView[],
  answers: Map<string, FakeAnswer> = new Map(),
) {
  const fake = fakeServices(answers);
  render(
    <ServicesProvider services={fake.services}>
      <Documents taskId={TASK} documents={documents} />
    </ServicesProvider>,
  );
  return fake;
}

test("a task with no document shows no block at all", () => {
  show([]);
  expect(document.querySelector('[data-slot="documents"]')).toBeNull();
});

test("lists every document and shows the first in a sandboxed frame", () => {
  show([DESIGN, NOTES]);
  expect(screen.getByText("Documents (2)")).toBeTruthy();
  const choices = document.querySelectorAll("[data-document]");
  expect([...choices].map((c) => c.textContent)).toEqual([
    "Gift message field",
    "Open questions",
  ]);
  const frame = document.querySelector('[data-slot="document-frame"]');
  // An empty sandbox: an opaque origin, no script, no form, no navigation.
  expect(frame?.getAttribute("sandbox")).toBe("");
  expect(frame?.getAttribute("sandbox")).not.toContain("allow-scripts");
  expect(frame?.getAttribute("sandbox")).not.toContain("allow-same-origin");
  expect(frame?.getAttribute("src")).toBe(
    `/api/task/${TASK}/document/design.html?version=2`,
  );
  const shown = document.querySelector('[data-slot="document-shown"]');
  expect(shown?.textContent).toContain("HTML page");
  expect(shown?.textContent).toContain("version 2");
  expect(shown?.textContent).toContain("attached by stage plan, visit 1");
  expect(
    document.querySelector('[data-slot="document-link"]')?.getAttribute("href"),
  ).toBe(`/api/task/${TASK}/document/design.html?version=2`);
});

test("Markdown is read as text and shown preformatted, not in a frame", async () => {
  const path = `/api/task/${TASK}/document/notes.md?version=1`;
  show([NOTES], new Map([[path, text("# Open questions\n\nNone yet.\n")]]));
  await waitFor(() =>
    expect(
      document.querySelector('[data-slot="text-block"]')?.textContent,
    ).toContain("# Open questions"),
  );
  expect(document.querySelector('[data-slot="document-frame"]')).toBeNull();
  expect(
    document.querySelector('[data-slot="document-shown"]')?.textContent,
  ).toContain("Markdown");
});

test("choosing another document shows that one", async () => {
  const path = `/api/task/${TASK}/document/notes.md?version=1`;
  show([DESIGN, NOTES], new Map([[path, text("# Open questions\n")]]));
  const choices = document.querySelectorAll("[data-document]");
  const second = choices[1];
  if (!second) throw new Error("the test needs two choices");
  fireEvent.click(second);
  await waitFor(() =>
    expect(
      document.querySelector('[data-slot="text-block"]')?.textContent,
    ).toContain("Open questions"),
  );
  expect(second.getAttribute("aria-pressed")).toBe("true");
});

test("says so when a document's text cannot be read", async () => {
  show([NOTES]);
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toContain(
      "Could not load this document",
    ),
  );
});
