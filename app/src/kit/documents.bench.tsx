import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import {
  DocumentCanvas,
  DocumentSaid,
  DocumentShown,
  DocumentSize,
  DocumentSource,
  DocumentStrip,
  DocumentText,
  DocumentWay,
  type Expanded,
  ExpandButton,
  OpenDocument,
} from "./documents.tsx";
import { Icon } from "./icon.tsx";
import { Segments } from "./list-bar.tsx";
import { Off } from "./off.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const stay = () => {};

/** Its versions, and the ways to have it outside the page. */
const actions = (name: string, version = 2) => (
  <>
    <Button size="small">
      v{version} · latest
      <span className="kit-spoken">: versions of {name}</span>
      <Icon name="open" />
    </Button>
    <DocumentWay href="/workbench" text="Open in new tab" about={name} />
    <DocumentWay href="/workbench" text="Download" about={name} saveAs={name} />
  </>
);

/** One that fills the page, or that could; a press changes nothing here. */
const expanded = (on: boolean): Expanded => ({
  on,
  region: { current: null },
  button: { current: null },
  turn: stay,
});

/** Too little room for a desktop: it is drawn smaller. */
const SMALLER = { width: 1280, scale: 0.4 };

const WIDTHS = [
  { value: "phone", label: "Phone" },
  { value: "tablet", label: "Tablet" },
  { value: "desktop", label: "Desktop" },
];

const WAYS = [
  { value: "design", label: "Design" },
  { value: "source", label: "Source" },
];

/** The choices of how an HTML document is shown, with these chosen. */
const tools = (width: string, way: string) => (
  <>
    <Segments label="Width" items={WIDTHS} value={width} onChange={stay} />
    <Segments label="Shown as" items={WAYS} value={way} onChange={stay} />
  </>
);

const SAFE = "Sandboxed · can't reach this page";

const foot = (name: string) => (
  <>
    <span>v2 made by plan · 56m ago</span>
    <Off look="link" text="Compare with v1" about={name} />
  </>
);

const SOURCE = `<!doctype html>
<html lang="en">
  <head>
    <title>Design: the nightly index</title>
    <style>
      h1 { margin: 0; }
    </style>
  </head>
  <body>
    <h1 id="title">The nightly index</h1>
    <!-- Drawn by the document itself. -->
    <script>
      document.getElementById("title").dataset.drawn = "yes";
    </script>
  </body>
</html>`;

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
          actions={actions("notes.md", 1)}
          foot={<span>v1 attached by sam · 1h ago</span>}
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
        safe={SAFE}
        facts="HTML page · version 2 · 11 KB · 56m ago"
        actions={
          <>
            {actions("design.html")}
            <ExpandButton expanded={expanded(false)} about="design.html" />
          </>
        }
        tools={tools("desktop", "design")}
        foot={foot("design.html")}
      >
        <DocumentCanvas width="desktop">
          <DocumentSaid text="Loading…" />
        </DocumentCanvas>
      </DocumentShown>
    ),
  },
  {
    name: "at the width of a phone",
    draw: () => (
      <DocumentShown
        name="phone.html"
        safe={SAFE}
        facts="HTML page · version 2 · 11 KB · 56m ago"
        tools={tools("phone", "design")}
      >
        <DocumentCanvas width="phone">
          <DocumentSaid text="Loading…" />
        </DocumentCanvas>
      </DocumentShown>
    ),
  },
  {
    name: "at the width of a tablet",
    draw: () => (
      <DocumentShown
        name="tablet.html"
        safe={SAFE}
        facts="HTML page · version 2 · 11 KB · 56m ago"
        tools={tools("tablet", "design")}
      >
        <DocumentCanvas width="tablet">
          <DocumentSaid text="Loading…" />
        </DocumentCanvas>
      </DocumentShown>
    ),
  },
  {
    name: "filling the page, drawn smaller, with the strip beside it",
    draw: (surface) => (
      <OpenDocument
        label={`A document that fills the page, on ${surface}`}
        onBack={stay}
        strip={
          <DocumentStrip
            label={`Back to the task, on ${surface}`}
            marks={[
              { icon: "clock", label: "Timeline", onPress: stay },
              { icon: "list", label: "Artifacts", onPress: stay },
              { icon: "info", label: "Metadata", onPress: stay },
            ]}
          />
        }
      >
        <DocumentShown
          name="wide.html"
          safe={SAFE}
          facts="HTML page · version 2 · 11 KB · 56m ago"
          actions={<ExpandButton expanded={expanded(true)} about="wide.html" />}
          tools={
            <>
              {tools("desktop", "design")}
              <DocumentSize fit={SMALLER} />
            </>
          }
        >
          <DocumentCanvas width="desktop" fit={SMALLER}>
            <DocumentSaid text="Loading…" />
          </DocumentCanvas>
        </DocumentShown>
      </OpenDocument>
    ),
  },
  {
    name: "as it is written",
    draw: () => (
      <DocumentShown
        name="source.html"
        safe={SAFE}
        facts="HTML page · version 1 of 2"
        tools={tools("desktop", "source")}
        foot={<span>v1, an earlier version. The newest is v2.</span>}
      >
        <DocumentSource text={SOURCE} label="source.html" language="html" />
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
          safe={SAFE}
          facts={LONG}
          actions={actions(`${UNBROKEN}.html`)}
          tools={tools("desktop", "source")}
          foot={<span>{LONG}</span>}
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
