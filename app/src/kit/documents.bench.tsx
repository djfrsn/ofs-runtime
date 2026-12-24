import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  DocumentSaid,
  DocumentShown,
  DocumentText,
  OpenDocument,
} from "./documents.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const stay = () => {};

const TEXT = "# Notes\n\n- The job starts at 02:00.\n- Keep the old index.";

// A named region: each has its own name here, as a page has one.
const STATES: readonly BenchState[] = [
  {
    name: "a text document",
    draw: (surface) => (
      <OpenDocument label={`A text document, on ${surface}`} onBack={stay}>
        <DocumentShown
          name="notes.md"
          facts="Markdown · version 1 · 412 B · 1h ago"
          open="/workbench"
        >
          <DocumentText text={TEXT} label="notes.md" />
        </DocumentShown>
      </OpenDocument>
    ),
  },
  {
    name: "framed, and what is said in place of it",
    draw: () => (
      <DocumentShown
        name="design.html"
        safe="Sandboxed · can't reach this page"
        facts="HTML page · version 2 · 11 KB · 56m ago"
        open="/workbench"
      >
        <DocumentSaid text="Loading…" />
      </DocumentShown>
    ),
  },
  {
    name: "none of that name",
    draw: (surface) => (
      <OpenDocument
        label={`No document of that name, on ${surface}`}
        onBack={stay}
      >
        <DocumentSaid text="This task has no document named notes.md." />
      </OpenDocument>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <OpenDocument label={`A long document, on ${surface}`} onBack={stay}>
        <DocumentShown
          name={`${UNBROKEN}.html`}
          safe="Sandboxed · can't reach this page"
          facts={LONG}
        >
          <DocumentText text={`${LONG}\n${UNBROKEN}`} label="long" />
        </DocumentShown>
      </OpenDocument>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "documents", title: "Documents", order: 401, states: STATES },
];
