/**
 * What a task changed: the two ways to it at the foot of the Artifacts tab, and the views they
 * lead to in the place of the timeline, its commits and its files. The commits are those of the
 * task's own log. The files and their lines are what the pull request has on its forge where that
 * was read; without it they are the files the commits name, and no lines are said.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ArtifactWay, ArtifactWays } from "../../kit/artifacts.tsx";
import {
  ChangeCard,
  CommitRow,
  FileRow,
  LineCounts,
  RestRow,
} from "../../kit/commits.tsx";
import { OpenDocument } from "../../kit/documents.tsx";
import { Link } from "../../kit/link.tsx";
import { useServices } from "../../shell/services.ts";
import {
  type CommitData,
  commitsQuery,
  countText,
  filesOf,
} from "./changes-reads.ts";
import { TaskFile } from "./editor.tsx";
import { plural, shortCommit } from "./event-parts.ts";
import { taskPlaceAddress, useTaskPlace } from "./place.ts";
import { type ChangesData, useLivePull } from "./pull-reads.ts";
import type { TaskData } from "./reads.ts";
import { ago } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

/** The task's commits: undefined until they are read, null from a server that does not say. */
export function useCommits(task: TaskData) {
  const { ask } = useServices();
  return useQuery(commitsQuery(ask, task.factory.id, task.id)).data;
}

/** What the forge says the pull request changes; `reading` while it has not answered. */
type Forge = ChangesData | "reading" | undefined;

function usePullChanges(task: TaskData, url: string): Forge {
  const live = useLivePull(task, url);
  const changes = live.pull?.reading?.changes;
  if (changes !== undefined) return changes;
  // Nothing was answered yet, and nothing says that nothing will be.
  return live.pull?.reading === undefined && live.problem === undefined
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

/** The ways to the commits and to the files, at the foot of the list of artifacts. */
export const ChangeWays = withForge(({ task, commits, forge }: Shown) => {
  const [place] = useTaskPlace(task.factory.id, task.id);
  const to = (view: "commits" | "files") =>
    taskPlaceAddress(task.factory.id, task.id, { view });
  const lines = forge === "reading" ? undefined : forge;
  return (
    <ArtifactWays>
      <ArtifactWay
        text="Commits"
        count={String(commits.length)}
        open={place.view === "commits"}
        to={to("commits")}
      />
      <ArtifactWay
        text="Files changed"
        count={
          forge === "reading"
            ? undefined
            : (lines?.files.toString() ?? countText(filesOf(commits)))
        }
        lines={lines}
        open={place.view === "files"}
        to={to("files")}
      />
    </ArtifactWays>
  );
});

/** Where a commit was made, as the way to that visit of its stage. */
function Made(props: { readonly task: TaskData; readonly commit: CommitData }) {
  const { task } = props;
  const { stage, visit } = props.commit;
  if (stage === undefined) return null;
  const at = task.stageVisits.findIndex(
    (one) => one.stage === stage && one.visit === visit,
  );
  const again = visit === undefined || visit < 2 ? "" : ` · visit ${visit}`;
  const text = stageName(stage) + again;
  if (at < 0) return <span title={stage}>{text}</span>;
  const path = taskPlaceAddress(task.factory.id, task.id, { stage: at + 1 });
  return (
    <Link
      small
      text={text}
      detail={stage + again}
      to={{ kind: "inside", path }}
    />
  );
}

function Commits(props: {
  readonly task: TaskData;
  readonly commits: readonly CommitData[];
  readonly now: string;
}) {
  const { task, commits, now } = props;
  return (
    <ChangeCard
      title="Commits"
      note={plural(commits.length, "commit")}
      said={commits.length === 0 ? ["This task has no commit."] : []}
    >
      {commits.map((one) => (
        <CommitRow
          key={one.commit}
          id={shortCommit(one.commit)}
          made={<Made task={task} commit={one} />}
          facts={[
            plural(one.pathCount, "file"),
            ...(one.at === undefined ? [] : [ago(one.at, now)]),
          ].join(" · ")}
          outside={
            one.url === undefined ? undefined : (
              <Link
                small
                text="On the forge"
                to={{ kind: "outside", url: one.url }}
              />
            )
          }
          paths={one.paths}
          more={one.pathCount - one.paths.length}
        />
      ))}
    </ChangeCard>
  );
}

const LOG_SAID = [
  "These are the files the task's commits name. Not recorded: the lines of a change.",
  "A commit that took in the target branch lists that branch's files with its own.",
];

function Files({ task, commits, forge }: Shown) {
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
        note={`${countText(files)} ${files.paths.length === 1 && !files.more ? "file" : "files"}`}
        said={files.paths.length === 0 ? ["No file was changed."] : LOG_SAID}
      >
        {files.paths.map((path) => (
          <FileRow
            key={path}
            path={path}
            name={<TaskFile task={task} file={path} />}
          />
        ))}
        {files.more && <RestRow text="and more that the commits do not list" />}
      </ChangeCard>
    );
  }
  const rest = forge.files - forge.list.length;
  const listed = forge.list.map(({ path }) => path).join("\n");
  return (
    <ChangeCard
      title="Files changed"
      note={
        <>
          {plural(forge.files, "file")} · <LineCounts {...forge} />
        </>
      }
      said={["As the pull request has them on its forge, against its target."]}
    >
      {forge.list.map(({ path, added, removed }) => (
        <FileRow
          key={path}
          path={path}
          name={<TaskFile task={task} file={path} listed={listed} />}
          lines={{ added, removed }}
        />
      ))}
      {rest > 0 && <RestRow text={`and ${rest} more`} />}
    </ChangeCard>
  );
}

const FilesChanged = withForge(Files);

const LABELS = { commits: "Commits", files: "Files changed" } as const;

/** The commits or the files of a task, in the place of its timeline, under the way back to it. */
export function ChangeView(props: {
  readonly task: TaskData;
  readonly view: keyof typeof LABELS;
  readonly now: string;
}) {
  const { task, view, now } = props;
  const [, go] = useTaskPlace(task.factory.id, task.id);
  const commits = useCommits(task);
  const title = LABELS[view];
  return (
    <OpenDocument
      label={title}
      key={view}
      onBack={() => go({ view: "timeline" })}
    >
      {commits === undefined || commits === null ? (
        <ChangeCard
          title={title}
          said={[
            commits === null
              ? "This server does not say."
              : "Reading the task's commits.",
          ]}
        />
      ) : view === "commits" ? (
        <Commits task={task} commits={commits} now={now} />
      ) : (
        <FilesChanged task={task} commits={commits} />
      )}
    </OpenDocument>
  );
}
