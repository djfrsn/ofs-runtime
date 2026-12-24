/**
 * The Documents view of a task: the documents attached to it (a spec, a design, a mock-up), and
 * one of them shown. The page never makes a document part of itself: an HTML document is framed
 * from its own address (`/api/task/<id>/document/<name>`, which the server answers under the
 * document's own policy), and Markdown and plain text are read as text. A file that a command stage
 * listed and could not attach stands in the list too, with the reason.
 */
import { useQuery } from "@tanstack/react-query";
import {
  DocumentFrame,
  DocumentItem,
  DocumentLeftOut,
  DocumentSaid,
  DocumentShown,
  Documents,
  DocumentText,
} from "../../kit/documents.tsx";
import { useServices } from "../../shell/services.ts";
import { documentPath } from "./depth-reads.ts";
import { useTaskPlace } from "./place.ts";
import type { DocumentData, TaskData } from "./reads.ts";
import { ago } from "./words.ts";

const KIND_WORDS = new Map([
  ["html", "HTML page"],
  ["markdown", "Markdown"],
  ["text", "plain text"],
]);

/** A size in the unit a person reads it in. */
function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** The address of one version of a document, as its own page. */
const versionPath = (task: string, one: DocumentData) =>
  `${documentPath(task, one.name)}?version=${one.version}`;

function By(props: { readonly document: DocumentData }) {
  const { by, size } = props.document;
  return (
    <>
      attached{" "}
      {by?.stage === undefined ? (
        "with the task"
      ) : (
        <>
          by <code>{by.stage}</code>
        </>
      )}{" "}
      · {sizeText(size)}
    </>
  );
}

/** Markdown and plain text: read as text, and shown as text. */
function Text(props: {
  readonly task: string;
  readonly document: DocumentData;
}) {
  const { ask } = useServices();
  const path = versionPath(props.task, props.document);
  const read = useQuery({
    queryKey: ["task-document", path],
    queryFn: async () => {
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return reply.text();
    },
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (read.isError)
    return <DocumentSaid text="This document cannot be read." />;
  if (read.data === undefined) return <DocumentSaid text="Loading…" />;
  return <DocumentText text={read.data} label={props.document.name} />;
}

export function DocumentsView(props: {
  readonly task: TaskData;
  readonly now: string;
}) {
  const { task, now } = props;
  const documents = task.documents ?? [];
  const [place, go] = useTaskPlace(task.factory.id, task.id);
  const shown = documents.find((one) => one.name === place.doc) ?? documents[0];
  const html = shown?.kind === "html";
  return (
    <Documents
      count={documents.length}
      about="Given to later stages as text"
      note="A stage can attach a spec, a design or a mock-up as one self-contained HTML file."
      list={
        <>
          {documents.map((one) => (
            <DocumentItem
              key={one.name}
              name={one.name}
              by={<By document={one} />}
              chosen={one.name === shown?.name}
              onChoose={() => go({ view: "documents", doc: one.name })}
            />
          ))}
          {(task.documentsLeftOut ?? []).map((one) => (
            <DocumentLeftOut
              key={`${one.stage} ${one.path}`}
              path={one.path}
              stage={one.stage}
              reason={one.reason}
            />
          ))}
        </>
      }
    >
      {shown === undefined ? (
        <DocumentSaid text="No document is attached to this task." />
      ) : (
        <DocumentShown
          name={shown.name}
          safe={html ? "Sandboxed · can't reach this page" : undefined}
          facts={[
            KIND_WORDS.get(shown.kind) ?? shown.kind,
            `version ${shown.version}`,
            ago(shown.at, now),
          ].join(" · ")}
          open={versionPath(task.id, shown)}
        >
          {html ? (
            <DocumentFrame
              key={versionPath(task.id, shown)}
              title={shown.title === "" ? shown.name : shown.title}
              src={versionPath(task.id, shown)}
            />
          ) : (
            <Text key={shown.name} task={task.id} document={shown} />
          )}
        </DocumentShown>
      )}
    </Documents>
  );
}
