/**
 * One document of a task (a spec, a design, a mock-up), opened from the list of its artifacts. The
 * page never makes a document part of itself: an HTML document is framed from its own address
 * (`/api/task/<id>/document/<name>`, which the server answers under the document's own policy), and
 * Markdown and plain text are read as text.
 */
import { useQuery } from "@tanstack/react-query";
import {
  DocumentFrame,
  DocumentSaid,
  DocumentShown,
  DocumentText,
  OpenDocument,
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

/** The document the address names, in the place of the timeline. */
export function DocumentView(props: {
  readonly task: TaskData;
  readonly name: string;
  readonly now: string;
}) {
  const { task, name, now } = props;
  const [, go] = useTaskPlace(task.factory.id, task.id);
  const shown = task.documents?.find((one) => one.name === name);
  return (
    <OpenDocument
      label="Document"
      key={name}
      onBack={() => go({ view: "timeline" })}
    >
      {shown === undefined ? (
        <DocumentSaid text={`This task has no document named ${name}.`} />
      ) : (
        <DocumentShown
          name={shown.name}
          safe={
            shown.kind === "html"
              ? "Sandboxed · can't reach this page"
              : undefined
          }
          facts={[
            KIND_WORDS.get(shown.kind) ?? shown.kind,
            `version ${shown.version}`,
            sizeText(shown.size),
            ago(shown.at, now),
          ].join(" · ")}
          open={versionPath(task.id, shown)}
        >
          {shown.kind === "html" ? (
            <DocumentFrame
              key={versionPath(task.id, shown)}
              title={shown.title === "" ? shown.name : shown.title}
              src={versionPath(task.id, shown)}
            />
          ) : (
            <Text task={task.id} document={shown} />
          )}
        </DocumentShown>
      )}
    </OpenDocument>
  );
}
