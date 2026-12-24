import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  DocumentItem,
  DocumentLeftOut,
  DocumentSaid,
  DocumentShown,
  Documents,
  DocumentText,
} from "./documents.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const stay = () => {};

const by = (stage: string, size: string) => (
  <>
    attached by <code>{stage}</code> · {size}
  </>
);

const TEXT = "# Notes\n\n- The job starts at 02:00.\n- Keep the old index.";

const STATES: readonly BenchState[] = [
  {
    name: "a text document",
    draw: () => (
      <Documents
        count={2}
        about="Given to later stages as text"
        note="A stage can attach a spec, a design or a mock-up as one self-contained HTML file."
        list={
          <>
            <DocumentItem
              name="notes.md"
              by={by("plan", "412 B")}
              chosen
              onChoose={stay}
            />
            <DocumentItem
              name="design.html"
              by={by("implement", "11 KB")}
              chosen={false}
              onChoose={stay}
            />
          </>
        }
      >
        <DocumentShown
          name="notes.md"
          facts="Markdown · version 1 · 1h ago"
          open="/workbench"
        >
          <DocumentText text={TEXT} label="notes.md" />
        </DocumentShown>
      </Documents>
    ),
  },
  {
    name: "framed, and what is said in place of it",
    draw: () => (
      <DocumentShown
        name="design.html"
        safe="Sandboxed · can't reach this page"
        facts="HTML page · version 2 · 56m ago"
        open="/workbench"
      >
        <DocumentSaid text="Loading…" />
      </DocumentShown>
    ),
  },
  {
    name: "one that could not be attached",
    draw: () => (
      <Documents
        count={0}
        list={
          <DocumentLeftOut
            path="report.html"
            stage="measure"
            reason="no such file was there when the command ended"
          />
        }
      >
        <DocumentSaid text="No document is attached to this task." />
      </Documents>
    ),
  },
  {
    name: "none",
    draw: () => (
      <Documents count={0} list={null}>
        <DocumentSaid text="No document is attached to this task." />
      </Documents>
    ),
  },
  {
    name: "long text",
    draw: () => (
      <Documents
        count={1}
        about={LONG}
        note={LONG}
        list={
          <>
            <DocumentItem
              name={`${UNBROKEN}.html`}
              by={by(UNBROKEN, "3.2 MB")}
              chosen
              onChoose={stay}
            />
            <DocumentLeftOut
              path={`${UNBROKEN}.md`}
              stage={UNBROKEN}
              reason={LONG}
            />
          </>
        }
      >
        <DocumentShown
          name={`${UNBROKEN}.html`}
          safe="Sandboxed · can't reach this page"
          facts={LONG}
        >
          <DocumentText text={`${LONG}\n${UNBROKEN}`} label="long" />
        </DocumentShown>
      </Documents>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "documents", title: "Documents", order: 401, states: STATES },
];
