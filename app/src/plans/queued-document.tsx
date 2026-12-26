/** A document of a queued task, in the task's window at its full width. */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  DocumentFrame,
  DocumentSaid,
  DocumentText,
} from "../kit/documents.tsx";
import { Markdown } from "../markdown.tsx";
import { useServices } from "../shell/services.ts";
import type { DocumentData } from "./queue-reads.ts";

function Text(props: {
  readonly path: string;
  readonly document: DocumentData;
}) {
  const { path, document } = props;
  const { ask } = useServices();
  const { data, isError } = useQuery({
    queryKey: ["queued-document", path],
    queryFn: async () => {
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return reply.text();
    },
    // An agent's new version takes the place of the one that is read, and nothing jumps between.
    placeholderData: keepPreviousData,
    retry: false,
  });
  if (data === undefined)
    return (
      <DocumentSaid
        text={isError ? "This document cannot be read." : "Loading"}
      />
    );
  return document.kind === "markdown" ? (
    <div className="ofs-task-request">
      <Markdown text={data} inCard />
    </div>
  ) : (
    <DocumentText text={data} label={document.name} />
  );
}

/** An HTML page stands in a frame that gives it nothing of this page; any other document is text. */
export const QueuedDocument = (props: {
  readonly path: string;
  readonly document: DocumentData;
}) =>
  props.document.kind === "html" ? (
    <DocumentFrame
      title={props.document.name}
      src={props.path}
      runs="scripts"
    />
  ) : (
    <Text {...props} />
  );
