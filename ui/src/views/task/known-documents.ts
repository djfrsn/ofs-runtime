/** The events of a task's documents, for `known-events.ts`: a payload, and words its body says. */
export const KNOWN_DOCUMENTS: ReadonlyArray<
  readonly [string, unknown, readonly string[]]
> = [
  [
    "document.attached",
    {
      name: "design.html",
      title: "Gift message field",
      kind: "html",
      size: 412,
      version: 2,
      sha256: "a".repeat(64),
      by: { kind: "stage", stage: "plan", visit: 1 },
    },
    [
      "Document design.html attached",
      "version 2 · html · 412 B · by stage plan, visit 1",
      "Gift message field",
    ],
  ],
  [
    "document.attached",
    {
      name: "notes.md",
      title: "Open questions",
      kind: "markdown",
      size: 96,
      version: 1,
      by: { kind: "person" },
    },
    ["Document notes.md attached", "by a person", "Open questions"],
  ],
  [
    "document.not_found",
    { visit: 1, paths: ["design.html", "docs/notes.md"] },
    [
      "2 declared documents not written by this stage",
      "x-ofs.documents · not an error",
      "docs/notes.md",
    ],
  ],
  [
    "document.refused",
    { visit: 1, path: "report.pdf", reason: "a document is .html or .md" },
    ["Document report.pdf not attached", "a document is .html or .md"],
  ],
];
