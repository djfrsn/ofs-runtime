/** The file a worker is written in: its text for the page of the worker, or what is said in its place. */
import { useQuery } from "@tanstack/react-query";
import { InPlace } from "../../kit/data-state.tsx";
import { kindOfFile } from "../../kit/code-tokens.ts";
import { CodeView, FileBox, FileHead, FileSaid } from "../../kit/file-view.tsx";
import { useServices } from "../../shell/services.ts";
import {
  type FileData,
  fileQuery,
  Refused,
  type WorkerData,
  workerFile,
} from "./reads.ts";

/** A file's text or what is said in its place, for the two cards that show it. */
export interface FileState {
  readonly file: FileData | undefined;
  /** What is said while there is no text: that it loads, or why there is none. */
  readonly said: string | undefined;
  readonly loading: boolean;
}

export function useFile(
  factory: string,
  worker: WorkerData,
  on: boolean,
): FileState {
  const { ask } = useServices();
  const name = workerFile(worker.id);
  const { data, error, isPending } = useQuery({
    ...fileQuery(ask, factory, name),
    enabled: on && worker.local,
  });
  if (!worker.local)
    return {
      file: undefined,
      said: "A shared worker has no file among this factory's files.",
      loading: false,
    };
  if (data !== undefined)
    return { file: data, said: undefined, loading: false };
  if (error instanceof Refused)
    return {
      file: undefined,
      said:
        error.status === 404
          ? "This file is not among the factory's files."
          : `The server does not show this file: ${error.message}.`,
      loading: false,
    };
  if (error !== null)
    return {
      file: undefined,
      said: "The server's answer about this file cannot be read.",
      loading: false,
    };
  return { file: undefined, said: undefined, loading: isPending };
}

export const Definition = ({
  name,
  state,
}: {
  name: string;
  state: FileState;
}) => (
  <FileBox>
    <FileHead name={name} lines={state.file?.lines} />
    {state.file === undefined ? (
      <FileSaid>
        <InPlace
          state={state.loading ? { kind: "loading" } : { kind: "ready" }}
          empty={state.said ?? ""}
        />
      </FileSaid>
    ) : (
      <CodeView label={name} text={state.file.text} kind={kindOfFile(name)} />
    )}
  </FileBox>
);
