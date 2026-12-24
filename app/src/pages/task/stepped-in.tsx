/**
 * When somebody stepped into a task: the cards of it among what happened, each at its time, and the
 * words of it in the facts. It says what the log records and works nothing out: a push nobody
 * recorded is not here (docs/decisions/step-in.md).
 */
import { timeText } from "../../kit/format.ts";
import type { FactRow } from "../../kit/record.tsx";
import { FactCode, FactNote, PlainPill } from "../../kit/record.tsx";
import type { RecordIconName } from "../../kit/record-icon.tsx";
import {
  StepInFound,
  StepInLine,
  StepInText,
  StepInWords,
} from "../../kit/step-in.tsx";
import { doerOf } from "../../data/who.ts";
import type { ResolvedData, StepInData, TaskData } from "./reads.ts";
import type { Source } from "./rows.ts";
import { ago } from "./words.ts";

/** The first characters of a commit, as every page writes one. */
export const shortCommit = (commit: string) => commit.slice(0, 7);

/** What each kind did, and its mark. */
const KINDS = new Map<
  string,
  { readonly title: string; readonly icon: RecordIconName }
>([
  ["take", { title: "Took the work over", icon: "hand" }],
  ["push", { title: "Pushed to the task's branch", icon: "send" }],
  ["merge", { title: "Merged it by hand", icon: "merge" }],
  ["rerun", { title: "Reran its checks", icon: "again" }],
  // The log says that the machine's config changed, and not which setting or for which task.
  ["config", { title: "Changed the machine's config", icon: "runtime" }],
  ["worktree", { title: "Changed files in its worktree", icon: "file" }],
  ["note", { title: "Note", icon: "edit" }],
  ["retry", { title: "Retried the task", icon: "play" }],
  ["cancel", { title: "Cancelled the task", icon: "cross" }],
]);

/** The step-ins as rows, each at its own time. */
export const stepInRows: Source = (task) =>
  (task.steppedIn ?? []).map((step, at) => ({
    at: step.at,
    entries: [{ kind: "step-in", id: `step-in/${at}/${step.at}`, step }],
  }));

export function StepIn(props: {
  readonly step: StepInData;
  readonly now: string;
}) {
  const { step, now } = props;
  const { title, icon } = KINDS.get(step.kind) ?? {
    title: "Stepped in",
    icon: "hand",
  };
  return (
    <StepInLine
      icon={icon}
      title={title}
      who={doerOf(step)}
      when={ago(step.at, now)}
      at={timeText(step.at)}
    >
      {step.branch !== undefined && (
        <StepInText>
          Moved it to <code>{step.branch}</code>
          {step.repo !== undefined && ` in ${step.repo}`}
          {step.commit !== undefined && (
            <>
              , at commit <code>{shortCommit(step.commit)}</code>
            </>
          )}
          .
        </StepInText>
      )}
      {step.text !== undefined && (
        <StepInWords text={step.text} note={step.kind === "note"} />
      )}
      {step.textCut === true && (
        <StepInText>
          These are its first words: the whole is in the task's events.
        </StepInText>
      )}
    </StepInLine>
  );
}

/** Where the runner found the work of a task it resolved by itself, and how it knew. */
function Found(props: {
  readonly task: TaskData;
  readonly resolved: ResolvedData;
}) {
  const { task, resolved } = props;
  const { found } = task;
  if (found === undefined) return <StepInWords text={resolved.note} />;
  const target = <code>{found.branch}</code>;
  const commit = resolved.commit !== undefined && (
    <code>{shortCommit(resolved.commit)}</code>
  );
  const inRepo = resolved.repo === undefined ? "" : ` in ${resolved.repo}`;
  if (found.signal === "named")
    return (
      <>
        <StepInText>
          A commit on {target} names this task in its message, so the task is
          resolved.
        </StepInText>
        {commit !== false && (
          <StepInFound
            what={
              <>
                Commit {commit}
                {inRepo}
              </>
            }
          />
        )}
      </>
    );
  const branch = task.repositories.find(
    ({ repository }) => repository === resolved.repo,
  )?.branch;
  return (
    <>
      <StepInText>
        Merging the task's branch into {target} would change nothing, so every
        line of its work is already there.
      </StepInText>
      <StepInFound
        what={
          <>
            Merge{" "}
            {branch === undefined ? "the task's branch" : <code>{branch}</code>}{" "}
            into {target}
          </>
        }
        result="0 files change"
        {...(commit !== false && {
          about: (
            <>
              Checked against {target} at {commit}
              {inRepo}
            </>
          ),
        })}
      />
    </>
  );
}

/** The end somebody gave the task afterwards: a person's word, or what the runner found. */
export function SettledRow(props: {
  readonly task: TaskData;
  readonly resolved: ResolvedData;
  readonly now: string;
}) {
  const { task, resolved, now } = props;
  const who = doerOf(resolved);
  const time = {
    who,
    when: ago(resolved.at, now),
    at: timeText(resolved.at),
  };
  if (who.kind === "runtime")
    return (
      <StepInLine
        icon="find"
        title={
          task.found === undefined
            ? "Found the work"
            : `Found the work on ${task.found.branch}`
        }
        good
        {...time}
      >
        <Found task={task} resolved={resolved} />
      </StepInLine>
    );
  const { commit } = resolved;
  return (
    <StepInLine
      icon="check"
      title="Marked resolved"
      pill={
        <PlainPill
          icon="check"
          text={commit === undefined ? "Resolved" : "Resolved ·"}
          code={commit && shortCommit(commit)}
        />
      }
      {...time}
    >
      <StepInWords text={resolved.note} />
    </StepInLine>
  );
}

/** How many names the facts have room for. */
const NAMES_MOST = 3;

/** "3 · sam", "1 · foreman-bot for sam", "None · 1 note"; no row for a task nobody stepped into. */
export function steppedInFacts(task: TaskData): FactRow[] {
  const all = task.steppedIn ?? [];
  const acts = all.filter(({ kind }) => kind !== "note");
  const notes = all.length - acts.length;
  const count = task.stepIns ?? 0;
  if (count === 0 && notes === 0) return [];
  const { resolved } = task;
  const doers = [...acts, ...(resolved === undefined ? [] : [resolved])]
    .map(doerOf)
    .filter(({ kind }) => kind !== "runtime");
  const names = [...new Set(doers.map(({ words }) => words))];
  const more = names.length - NAMES_MOST;
  const parts = [
    count === 0 ? "None" : count.toLocaleString("en-US"),
    names.length === 0
      ? undefined
      : names.slice(0, NAMES_MOST).join(", ") +
        (more > 0 ? ` and ${more} more` : ""),
    notes === 0 ? undefined : `${notes} note${notes === 1 ? "" : "s"}`,
  ];
  return [
    {
      label: "Stepped in",
      value: parts.filter((part) => part !== undefined).join(" · "),
    },
  ];
}

const commitFact = (commit: string, repo: string | undefined, sep: string) => (
  <>
    <FactCode text={shortCommit(commit)} />
    {repo !== undefined && <FactNote text={`${sep}${repo}`} />}
  </>
);

/** How and when the task was finished from outside, and the commit its work is in. */
export function settledFacts(task: TaskData, now: string): FactRow[] {
  const { resolved, finishedByHand: hand, found } = task;
  const rows: FactRow[] = [];
  if (hand !== undefined)
    rows.push({ label: "Finished", value: ago(hand.at, now) });
  else if (resolved !== undefined)
    rows.push({
      label: "Resolved",
      value: `${ago(resolved.at, now)} · by ${doerOf(resolved).words}`,
    });
  if (found !== undefined)
    rows.push({
      label: "How",
      value:
        found.signal === "named"
          ? "The commit names the task"
          : `Its branch adds nothing to ${found.branch}`,
    });
  const commit = hand?.commit ?? resolved?.commit;
  // Of work found by what its branch changes, it is the commit it was compared with, not its own.
  const compared = found?.signal === "no-change";
  if (commit !== undefined)
    rows.push({
      label: compared ? "Compared at" : "Commit",
      value: commitFact(
        commit,
        hand?.repo ?? resolved?.repo,
        compared ? " in " : " · ",
      ),
    });
  return rows;
}
