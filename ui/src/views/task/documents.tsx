/**
 * The documents attached to a task: a spec, a design or a mock-up written by the person who
 * started it or by an agent of one of its stages (docs/execution.md).
 *
 * A document is never part of this page. It is served from its own address under its own policy
 * (`/api/task/<id>/document/<name>`) and shown in a frame with an empty `sandbox` attribute — no
 * script, no same origin, no forms, no navigation — with a link that opens it in its own tab.
 * Markdown and plain text are not HTML: the page reads them as text and shows them preformatted.
 *
 * Built on the shared kit and deliberately plain: the views are going to be redesigned.
 */
import { useEffect, useState } from "react";
import type { TaskDocumentView } from "../../../../src/ui/server/api-types.ts";
import { byteSize, stamp } from "../../format.ts";
import { useOnDemand } from "../../data/services.tsx";
import { Button } from "../../kit/button.tsx";
import { SectionTitle, TextBlock } from "../../kit/text.tsx";

/** The kind as the server sends it (a word of the log), in the words the page shows. */
const KIND_WORDS = new Map<string, string>([
  ["html", "HTML page"],
  ["markdown", "Markdown"],
  ["text", "plain text"],
]);

/** The address of one document of one task, with its version pinned. */
function documentPath(taskId: string, document: TaskDocumentView): string {
  const task = encodeURIComponent(taskId);
  const name = encodeURIComponent(document.name);
  return `/api/task/${task}/document/${name}?version=${document.version}`;
}

/** Who attached a document, in words. */
function attachedBy(document: TaskDocumentView): string {
  return document.by.kind === "person"
    ? "a person, with the task"
    : `stage ${document.by.stage}, visit ${document.by.visit}`;
}

function documentMeta(document: TaskDocumentView): string {
  return `${KIND_WORDS.get(document.kind) ?? document.kind} · ${byteSize(document.size)} · version ${document.version} · attached by ${attachedBy(document)} · ${stamp(document.at)}`;
}

/** Markdown and plain text, read as text and shown preformatted by this page. */
function DocumentText(props: {
  readonly path: string;
  readonly label: string;
}) {
  const onDemand = useOnDemand();
  const [state, setState] = useState<{ text: string; error: string | null }>({
    text: "",
    error: null,
  });
  const { path } = props;
  useEffect(() => {
    let live = true;
    void onDemand.text(path).then((answer) => {
      if (!live) return;
      setState(
        answer.kind === "failed"
          ? { text: "", error: answer.message }
          : { text: answer.data.text, error: null },
      );
    });
    return () => {
      live = false;
    };
  }, [onDemand, path]);
  if (state.error !== null) {
    return (
      <p role="status" className="m-0 mt-xs text-muted">
        Could not load this document: {state.error}
      </p>
    );
  }
  return (
    <TextBlock mono height="tall" label={props.label}>
      {state.text}
    </TextBlock>
  );
}

/** The chosen document: an HTML page in a sandboxed frame, anything else as text. */
function Shown(props: {
  readonly taskId: string;
  readonly document: TaskDocumentView;
}) {
  const { document, taskId } = props;
  const path = documentPath(taskId, document);
  const label = `Document ${document.name} of task ${taskId}`;
  return (
    <div data-slot="document-shown" className="mt-xs">
      <p className="m-0 text-sm text-muted">
        {documentMeta(document)} ·{" "}
        <a
          data-slot="document-link"
          href={path}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open in its own tab
        </a>
      </p>
      {document.kind === "html" ? (
        <iframe
          sandbox=""
          title={label}
          loading="lazy"
          referrerPolicy="no-referrer"
          src={path}
          data-slot="document-frame"
          className="mt-xs block h-105 w-full rounded-sm frame border-line bg-surface max-md:h-80"
        />
      ) : (
        <DocumentText path={path} label={label} />
      )}
    </div>
  );
}

/**
 * The block: every document of the task, and the chosen one below them. The newest version of
 * each name is what the page shows; `ofs document <task> <name> --version n` reads an earlier one.
 */
export function Documents(props: {
  readonly taskId: string;
  readonly documents: readonly TaskDocumentView[];
}) {
  const { documents, taskId } = props;
  const [chosen, setChosen] = useState(0);
  if (documents.length === 0) return null;
  const shown = documents[Math.min(chosen, documents.length - 1)];
  return (
    <section
      // Not the task id: the page's other regions are named by it, and one name must not be
      // part of another or a test (and a screen reader's list) cannot tell them apart.
      aria-label="Documents attached to this task"
      data-slot="documents"
      className="mt-md"
    >
      <SectionTitle level={3}>{`Documents (${documents.length})`}</SectionTitle>
      <p className="m-0 text-sm text-muted">
        Written by a person or by an agent of this task, and given to its stages
        as text. Each one is its own document: it runs no script and loads
        nothing.
      </p>
      <ul className="m-0 mt-xs flex list-none flex-wrap gap-2xs p-0">
        {documents.map((document, index) => (
          <li key={document.name}>
            <Button
              variant="quiet"
              pressed={document === shown}
              onPress={() => setChosen(index)}
              data-document={document.name}
            >
              <span className="verbatim">{document.title}</span>
            </Button>
          </li>
        ))}
      </ul>
      {shown === undefined ? null : <Shown taskId={taskId} document={shown} />}
    </section>
  );
}
