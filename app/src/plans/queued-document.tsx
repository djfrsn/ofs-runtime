/** A document of a queued task, in the task's window at its full width. */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../kit/button.tsx";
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

/**
 * An HTML page. Only it knows how far it was read, and a new version starts at its top: so the one
 * that is read stays until the reader asks for the other.
 */
function Page(props: { readonly path: string; readonly title: string }) {
  const { path, title } = props;
  const [read, setRead] = useState(path);
  return (
    <>
      <div role="status" className="ofs-task-newer">
        {read !== path && (
          <Button size="small" onClick={() => setRead(path)}>
            Show new version
          </Button>
        )}
      </div>
      <DocumentFrame title={title} src={read} runs="scripts" />
    </>
  );
}

/** An HTML page stands in a frame that gives it nothing of this page; any other document is text. */
export const QueuedDocument = (props: {
  readonly path: string;
  readonly document: DocumentData;
}) =>
  props.document.kind === "html" ? (
    <Page path={props.path} title={props.document.name} />
  ) : (
    <Text {...props} />
  );
