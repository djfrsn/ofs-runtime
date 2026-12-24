/** Made-up answers for the documents of a task. Every name is made up. */
import { minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import { type PageState, PlainText } from "../bench.ts";
import { made, WAITING } from "./seed.ts";
import type { TaskDetailView } from "./seed-types.ts";

type Attached = TaskDetailView["documents"][number];

const DESIGN: Attached = {
  name: "design.html",
  title: "Design: the nightly index",
  kind: "html",
  size: 6_240,
  version: 2,
  by: { kind: "stage", stage: "plan", visit: 1 },
  at: minutesAgo(56),
};

const NOTES: Attached = {
  name: "notes.md",
  title: "Notes",
  kind: "markdown",
  size: 412,
  version: 1,
  by: { kind: "person" },
  at: minutesAgo(62),
  actor: { kind: "person", name: "sam", via: "cli" },
};

const NOTES_TEXT = `# Notes for the nightly index

- The job starts at 02:00 and may take an hour.
- Keep the index of the day before until the new one is whole.

<script>document.title = "a script in a text document"</script>
`;

/** As its source is read; in the workbench nothing frames it, since no server there has it. */
const DESIGN_TEXT = `<!doctype html>
<html lang="en">
  <head><title>Design: the nightly index</title></head>
  <body>
    <h1 id="title">The nightly index</h1>
    <script>document.getElementById("title").dataset.drawn = "yes";</script>
  </body>
</html>
`;

const documentPath = (id: string, { name, version }: Attached) =>
  `/api/task/${id}/document/${encodeURIComponent(name)}?version=${version}`;

function state(
  name: string,
  id: string,
  has: Attached[] | Pick<TaskDetailView, "documents" | "documentsLeftOut">,
  search: string,
  texts: readonly (readonly [Attached, string])[] = [],
): PageState {
  const listed = Array.isArray(has) ? { documents: has } : has;
  const { at, answers } = made({ ...WAITING, id, ...listed });
  return {
    name,
    at: at + search,
    answers: new Map<string, object>([
      ...answers,
      ...texts.map(
        ([one, text]) => [documentPath(id, one), new PlainText(text)] as const,
      ),
    ]),
  };
}

const LONG_NOTES: Attached = { ...NOTES, name: "more-notes.md", size: 20_480 };

const LONG_DOC: Attached = {
  ...NOTES,
  name: `${UNBROKEN}.md`,
  title: LONG,
  size: 3_400_000,
  by: { kind: "stage", stage: UNBROKEN, visit: 3 },
};

/** Each state with its id in the address of the workbench. */
export const DOCUMENT_STATES: readonly (readonly [string, PageState])[] = [
  [
    "documents",
    // The text one is shown: a frame would ask the real server, which has no such task.
    state(
      "Documents: a text document, and an HTML one beside it",
      "t-doc1",
      [NOTES, DESIGN],
      "?view=documents&doc=notes.md",
      [
        [NOTES, NOTES_TEXT],
        [DESIGN, DESIGN_TEXT],
        [{ ...DESIGN, version: 1 }, DESIGN_TEXT.replace("nightly", "weekly")],
      ],
    ),
  ],
  [
    "documents-text",
    state(
      "Documents: one chosen by the address",
      "t-doc2",
      [LONG_NOTES, NOTES],
      "?view=documents&doc=notes.md",
      [[NOTES, NOTES_TEXT]],
    ),
  ],
  [
    "documents-none",
    state("Documents: none attached", "t-doc3", [], "?view=documents"),
  ],
  [
    "documents-left-out",
    state(
      "Documents: files a command stage could not attach",
      "t-doc6",
      {
        documents: [NOTES],
        documentsLeftOut: [
          {
            stage: "record",
            visit: 1,
            path: "recording.html",
            reason:
              "recording.html is 3400000 bytes, and a document is at most 2097152 bytes. Write a shorter one.",
          },
          {
            stage: "record",
            visit: 1,
            path: "chart.html",
            reason: "no such file was there when the command ended",
          },
        ],
      },
      "?view=documents",
      [[NOTES, NOTES_TEXT]],
    ),
  ],
  [
    "documents-unread",
    state(
      "Documents: one that cannot be read",
      "t-doc4",
      [NOTES],
      "?view=documents&doc=notes.md",
    ),
  ],
  [
    "documents-long",
    state(
      "Documents: long names",
      "t-doc5",
      [LONG_DOC, DESIGN],
      `?view=documents&doc=${UNBROKEN}.md`,
      [[LONG_DOC, `${LONG}\n${UNBROKEN}`]],
    ),
  ],
];
