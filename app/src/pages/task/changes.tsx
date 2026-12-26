/**
 * What a task changed, at the foot of the Artifacts tab: its commits, in a drop-down
 * (`commit-list.tsx`), and the way to its files, which are drawn here in the place of the timeline. The files and their lines are what the pull request has on its forge where that
 * was read; without it they are the files the commits name, and no lines are said.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ArtifactWay, ArtifactWays } from "../../kit/artifacts.tsx";
import { ChangeCard, LineCounts, RestRow } from "../../kit/commits.tsx";
import { OpenDocument } from "../../kit/documents.tsx";
import { useServices } from "../../shell/services.ts";
import {
  type CommitData,
  commitsQuery,
  countText,
  filesOf,
  repositoryAt,
} from "./changes-reads.ts";
import { CommitList } from "./commit-list.tsx";
import { TaskFile } from "./editor.tsx";
import { plural } from "./event-parts.ts";
import { ChangedFile } from "./file-change.tsx";
import { fileChangeOf } from "./file-change-reads.ts";
import { taskPlaceAddress, usualSide, useTaskPlace } from "./place.ts";
import { type ChangesData, useLivePull } from "./pull-reads.ts";
import type { TaskData } from "./reads.ts";

/** The task's commits: undefined until they are read, null from a server that does not say. */
export function useCommits(task: TaskData) {
  const { ask } = useServices();
  return useQuery(commitsQuery(ask, task.factory.id, task.id)).data;
}

/** What the forge says the pull request changes; `reading` while it has not answered. */
type Forge =
  | (ChangesData & {
      /** The commit it was read for. */
      readonly commit: string;
      readonly url: string;
    })
  | "reading"
  | undefined;

function usePullChanges(task: TaskData, url: string): Forge {
  const live = useLivePull(task, url);
  const reading = live.pull?.reading;
  if (reading?.changes !== undefined)
    return { ...reading.changes, commit: reading.commit, url };
  // Nothing was answered yet, and nothing says that nothing will be.
  return reading === undefined && live.problem === undefined
    ? "reading"
    : undefined;
}

interface Shown {
  readonly task: TaskData;
  readonly commits: readonly CommitData[];
  readonly forge: Forge;
}

/** Draws `Part` with what the forge says, which is asked only of a task that has a pull request. */
function withForge(Part: (props: Shown) => ReactNode) {
  const Pulled = (props: Omit<Shown, "forge"> & { readonly url: string }) => (
    <Part {...props} forge={usePullChanges(props.task, props.url)} />
  );
  return function Changed(props: Omit<Shown, "forge">) {
    const url = props.task.delivery?.url;
    return url === undefined ? (
      <Part {...props} forge={undefined} />
    ) : (
      <Pulled {...props} url={url} />
    );
  };
}

const FilesWay = withForge(({ task, commits, forge }: Shown) => {
  const [place] = useTaskPlace(task.factory.id, task.id);
  const lines = forge === "reading" ? undefined : forge;
  return (
    <ArtifactWay
      text="Files changed"
      count={
        forge === "reading"
          ? undefined
          : (lines?.files.toString() ?? countText(filesOf(commits)))
      }
      lines={lines}
      open={place.view === "files"}
      to={taskPlaceAddress(task.factory.id, task.id, { view: "files" })}
    />
  );
});

/**
 * The commits and the way to the files, at the foot of the list of artifacts: once there is a
 * commit, or where the address asks for the commits.
 */
export function ChangeWays(props: {
  readonly task: TaskData;
  readonly commits: ReturnType<typeof useCommits>;
  readonly now: string;
}) {
  const { task, commits, now } = props;
  const [place] = useTaskPlace(task.factory.id, task.id);
  const some = commits != null && commits.length > 0;
  if (!some && place.view !== "commits") return null;
  return (
    <ArtifactWays>
      <CommitList task={task} commits={commits} now={now} />
      {some && <FilesWay task={task} commits={commits} />}
    </ArtifactWays>
  );
}

const LOG_SAID = [
  "These are the files the task's commits name. The lines of a file are counted when it is opened.",
  "A commit that took in the target branch lists that branch's files with its own.",
];

function Files({ task, commits, forge }: Shown) {
  const newest = commits.at(-1)?.commit ?? "";
  if (forge === "reading")
    return (
      <ChangeCard
        title="Files changed"
        said={["Reading what the pull request changes."]}
      />
    );
  if (forge === undefined) {
    const files = filesOf(commits);
    return (
      <ChangeCard
        title="Files changed"
        note={`${countText(files)} ${files.files.length === 1 && !files.more ? "file" : "files"}`}
        said={files.files.length === 0 ? ["No file was changed."] : LOG_SAID}
      >
        {files.files.map(({ repository, path }) => (
          <ChangedFile
            key={`${repository} ${path}`}
            asked={{
              read: fileChangeOf(task.id),
              repository,
              path,
              at: newest,
            }}
            name={<TaskFile task={task} file={path} parted />}
          />
        ))}
        {files.more && <RestRow text="and more that the commits do not list" />}
      </ChangeCard>
    );
  }
  const repository = repositoryAt(commits, forge.url) ?? "";
  const at = `${newest} ${forge.commit}`;
  const rest = forge.files - forge.list.length;
  const listed = forge.list.map(({ path }) => path).join("\n");
  return (
    <ChangeCard
      title="Files changed"
      note={
        <>
          {plural(forge.files, "file")} ·{" "}
          <LineCounts added={forge.added} removed={forge.removed} />
        </>
      }
      said={["As the pull request has them on its forge, against its target."]}
    >
      {forge.list.map(({ path, added, removed, change }) => (
        <ChangedFile
          key={path}
          asked={{ read: fileChangeOf(task.id), repository, path, at }}
          name={<TaskFile task={task} file={path} listed={listed} parted />}
          kind={change}
          lines={{ added, removed }}
        />
      ))}
      {rest > 0 && <RestRow text={`and ${rest} more`} />}
    </ChangeCard>
  );
}

const FilesChanged = withForge(Files);

const TITLE = "Files changed";

/** The files a task changed, in the place of its timeline, under the way back to it. */
export function ChangeView({ task }: { readonly task: TaskData }) {
  const [, go] = useTaskPlace(task.factory.id, task.id, usualSide(task));
  const commits = useCommits(task);
  return (
    <OpenDocument label={TITLE} onBack={() => go({ view: "timeline" })}>
      {commits === undefined || commits === null ? (
        <ChangeCard
          title={TITLE}
          said={[
            commits === null
              ? "This server does not say."
              : "Reading the task's commits.",
          ]}
        />
      ) : (
        <FilesChanged task={task} commits={commits} />
      )}
    </OpenDocument>
  );
}
