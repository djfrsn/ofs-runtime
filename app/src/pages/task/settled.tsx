/**
 * Over both columns, of a task whose work is done although the factory did not finish it: that a
 * person landed it, or that the runner found it where it was to go. Both say what the task's own
 * end was.
 */
import type { ReactNode } from "react";
import { ButtonLink } from "../../kit/button.tsx";
import { NotBuiltButton } from "../../kit/gate-card.tsx";
import { Link } from "../../kit/link.tsx";
import { Notice } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { branchOf, type MatchData } from "../../data/near-match.ts";
import { doerOf } from "../../data/who.ts";
import type { TaskData } from "./reads.ts";
import { shortCommit } from "./stepped-in.tsx";
import { ago, durationText, sentence } from "./words.ts";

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

/** A count of seconds as the runtime writes it, in the words of the page. */
const inWords = (text: string) =>
  text.replaceAll(/\b(\d{3,})s\b/g, (_, seconds: string) =>
    durationText(Number(seconds) * 1000),
  );

/** What the task's own end was: its first clause. The timeline has the whole of the reason. */
function ownEnd({ status, failureReason }: TaskData): string | undefined {
  if (status === "completed") return undefined;
  if (status === "cancelled") return "The task was cancelled.";
  const [first = ""] = (failureReason ?? "").split(": ");
  return first === ""
    ? "The task failed."
    : sentence(`The task failed: ${inWords(first)}`);
}

/** Where the runner may find a forge, in front of the name of a repository. */
const FORGE = /^github:/;

const PULL_URL = /^(https:\/\/[^/]+\/([^/]+\/[^/]+))\/pull\/\d+$/;

/** The address of a repository, where the task's own data has one. */
function repoUrl({ delivery }: TaskData, repo: string | undefined) {
  if (repo !== undefined && FORGE.test(repo))
    return `https://github.com/${repo.replace(FORGE, "")}`;
  const [, url, name] = PULL_URL.exec(delivery?.url ?? "") ?? [];
  return repo === undefined || repo === name ? url : undefined;
}

/** A word that leads outside where its address is known, and is only the word where it is not. */
function Way(props: {
  readonly text: string;
  readonly url: string | undefined;
  readonly code?: boolean;
}) {
  const { text, url, code } = props;
  const words =
    url === undefined ? (
      text
    ) : (
      <Link text={text} to={{ kind: "outside", url }} />
    );
  return code === true ? <code>{words}</code> : words;
}

/** "A person", where nobody's name is recorded; a name is written as it is. */
const opening = (words: string) => words.replace(/^a(?=n? )/, "A");

const HELPED = "It counts as finished, with help.";

/** Who landed it and where it is. What they wrote about it stands in the timeline, in full. */
function byHand(task: TaskData): ReactNode {
  const { resolved, delivery } = task;
  if (resolved === undefined) {
    const merged = task.steppedIn?.findLast(({ kind }) => kind === "merge");
    const who = merged === undefined ? "A person" : doerOf(merged).words;
    return `${opening(who)} merged it by hand. ${HELPED}`;
  }
  const { commit, repo } = resolved;
  const url = repoUrl(task, repo);
  return (
    <>
      {opening(doerOf(resolved).words)} finished the work
      {repo !== undefined && (
        <>
          {" in "}
          <Way text={repo.replace(FORGE, "")} url={url} />
        </>
      )}
      {commit !== undefined && (
        <>
          {" as "}
          <Way
            text={shortCommit(commit)}
            url={url === undefined ? undefined : `${url}/commit/${commit}`}
            code
          />
        </>
      )}
      {delivery !== undefined && (
        <>
          {". Its pull request is "}
          <Way text={`#${delivery.number}`} url={delivery.url} />
        </>
      )}
      . {HELPED}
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
        foot={end}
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
