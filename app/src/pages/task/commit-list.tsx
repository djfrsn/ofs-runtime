/**
 * The commits of a task in a drop-down of the column beside it, the newest first. It is open after a
 * press of its button, and where the address asks for it (`?view=commits`).
 */
import { useState } from "react";
import {
  CommitMenu,
  LocalCommit,
  PushedCommit,
} from "../../kit/commit-menu.tsx";
import { stageName } from "../../kit/stage-words.ts";
import type { CommitData } from "./changes-reads.ts";
import { plural, shortCommit } from "./event-parts.ts";
import { usualSide, useTaskPlace } from "./place.ts";
import type { TaskData } from "./reads.ts";
import { ago } from "./words.ts";

function Commit(props: { readonly commit: CommitData; readonly now: string }) {
  const { commit, now } = props;
  const { stage, visit, at, url, size } = commit;
  const id = shortCommit(commit.commit);
  const words = {
    id,
    // An old one may have no title: then it is what it is, and its id stands under it.
    title: commit.title ?? "Commit without a title",
    facts: [
      ...(stage === undefined ? [] : [stageName(stage)]),
      ...(at === undefined ? [] : [ago(at, now)]),
    ],
  };
  if (url !== undefined) return <PushedCommit {...words} url={url} />;
  const inVisit = visit === undefined ? "" : `, visit ${visit}`;
  return (
    <LocalCommit
      {...words}
      whole={commit.commit}
      made={stage === undefined ? undefined : stageName(stage) + inVisit}
      files={plural(commit.pathCount, "file")}
      lines={size ?? undefined}
      paths={commit.paths}
      more={commit.pathCount - commit.paths.length}
    />
  );
}

function footOf(commits: readonly CommitData[] | null | undefined): string {
  if (commits === undefined) return "Reading the task's commits.";
  if (commits === null) return "This server does not say.";
  return commits.length === 0
    ? "This task has no commit."
    : plural(commits.length, "commit");
}

export function CommitList(props: {
  readonly task: TaskData;
  /** Undefined until they are read, null from a server that does not say. */
  readonly commits: readonly CommitData[] | null | undefined;
  readonly now: string;
}) {
  const { task, commits, now } = props;
  const [place, go] = useTaskPlace(task.factory.id, task.id, usualSide(task));
  const [pressed, press] = useState(false);
  const asked = place.view === "commits";
  return (
    <CommitMenu
      count={commits?.length}
      open={pressed || asked}
      onOpen={(open) => {
        press(open);
        // Closed, the address no longer says that it is open.
        if (!open && asked) go({ view: "timeline" });
      }}
      foot={footOf(commits)}
    >
      {commits?.toReversed().map((one) => (
        <Commit key={one.commit} commit={one} now={now} />
      ))}
    </CommitMenu>
  );
}
