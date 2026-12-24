/**
 * Over both columns, of a task whose work is done although the factory did not finish it: that a
 * person landed it, or that the runner found it where it was to go. Both say what the task's own
 * end was, since that stays in its log and its numbers.
 */
import type { ReactNode } from "react";
import { ButtonLink } from "../../kit/button.tsx";
import { NotBuiltButton } from "../../kit/gate-card.tsx";
import { Notice } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { branchOf, type MatchData } from "../../data/near-match.ts";
import { doerOf } from "../../data/who.ts";
import type { TaskData } from "./reads.ts";
import { shortCommit } from "./stepped-in.tsx";
import { ago, sentence } from "./words.ts";

/** The way to the pull request; without one nothing knows the address of a commit. */
function OnGitHub({ task }: { readonly task: TaskData }) {
  const icon = <RecordIcon name="outside" />;
  const compare = task.found?.signal === "no-change";
  if (compare || task.delivery === undefined)
    return (
      <NotBuiltButton
        icon={icon}
        text={compare ? "Compare on GitHub" : "Open on GitHub"}
        about={
          compare
            ? "compare the task's branch with the branch that holds its work"
            : "open the commit where the work is"
        }
      />
    );
  return (
    <ButtonLink
      icon={icon}
      text="Open on GitHub"
      to={{ kind: "outside", url: task.delivery.url }}
    />
  );
}

/** What the task's own end was, which nothing changes. */
function ownEnd({ status, failureReason }: TaskData): string | undefined {
  if (status === "completed") return undefined;
  const end =
    status === "cancelled"
      ? "This task was cancelled."
      : sentence(
          failureReason === undefined
            ? "This task failed"
            : `This task failed: ${failureReason}`,
        );
  return `${end} That stays in its log and its numbers.`;
}

/** How much of what was left a notice has room for. */
const GIST_MOST = 280;

const HELPED = "It counts as finished with help, not done by the factory.";

/** The first line of what was left, as a sentence after another: the card under it has all of it. */
function gist(text = ""): string {
  const [line = ""] = text.trim().split("\n");
  if (line === "") return "";
  return line.length > GIST_MOST
    ? ` ${line.slice(0, GIST_MOST).trimEnd()}…`
    : ` ${sentence(line)}`;
}

/** "A person", where nobody's name is recorded; a name is written as it is. */
const opening = (words: string) => words.replace(/^a(?=n? )/, "A");

/** Who landed it and where it is, and the words they left. */
function byHand(task: TaskData): ReactNode {
  const { resolved } = task;
  if (resolved === undefined) {
    const merged = task.steppedIn?.findLast(({ kind }) => kind === "merge");
    if (merged === undefined) return "A person merged it by hand.";
    return `${opening(doerOf(merged).words)} merged it by hand.${gist(merged.text)}`;
  }
  const { commit, repo, note } = resolved;
  return (
    <>
      {opening(doerOf(resolved).words)} finished the work
      {repo !== undefined && ` in ${repo}`}
      {commit !== undefined && (
        <>
          {" "}
          as <code>{shortCommit(commit)}</code>
        </>
      )}
      .{gist(note)}
    </>
  );
}

/** The commit a person confirmed: the runner found it, and they said that it is the work. */
function wasConfirmed(match: MatchData, who: string): ReactNode {
  const branch = <code>{branchOf(match)}</code>;
  return (
    <>
      The work is on {branch} in {match.repo} as{" "}
      <code>{shortCommit(match.commit)}</code>. The factory found it:{" "}
      {match.matching} of the task's {match.total} changed lines are on {branch}
      . {opening(who)} confirmed it.
    </>
  );
}

/** Where the runner found it, and how it knew. */
function wasFound(task: TaskData): ReactNode {
  const { found, resolved, confirmed } = task;
  if (resolved === undefined) return null;
  if (confirmed !== undefined)
    return wasConfirmed(confirmed, doerOf(resolved).words);
  if (found === undefined) return sentence(resolved.note);
  const at = resolved.commit !== undefined && (
    <code>{shortCommit(resolved.commit)}</code>
  );
  const inRepo = resolved.repo === undefined ? "" : ` in ${resolved.repo}`;
  if (found.signal === "named")
    return (
      <>
        The work is on <code>{found.branch}</code>
        {inRepo}
        {at !== false && <> as {at}</>}. Its commit message names this task.
      </>
    );
  return (
    <>
      Every line of this task's work is already on <code>{found.branch}</code>
      {inRepo}: merging the task's branch changes nothing.
      {at !== false && <> It was compared with {at}.</>}
    </>
  );
}

export function Settled(props: {
  readonly task: TaskData;
  readonly now: string;
}) {
  const { task, now } = props;
  const { finishedByHand: hand, resolved } = task;
  const actions = <OnGitHub task={task} />;
  const end = ownEnd(task);
  if (hand !== undefined)
    return (
      <Notice
        tone="hand"
        label="Finished by hand"
        title="Finished by hand"
        when={ago(hand.at, now)}
        foot={end === undefined ? HELPED : `${HELPED} ${end}`}
        actions={actions}
      >
        {byHand(task)}
      </Notice>
    );
  if (resolved === undefined) return null;
  return (
    <Notice
      tone="found"
      {...(task.confirmed !== undefined && { icon: "check" })}
      label="Task resolved"
      title={`Resolved by ${doerOf(resolved).words}`}
      when={ago(resolved.at, now)}
      foot={end}
      actions={actions}
    >
      {wasFound(task)}
    </Notice>
  );
}
