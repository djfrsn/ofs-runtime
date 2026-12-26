/**
 * A task that failed: what stopped it, what was tried before, and what is kept, with the two
 * answers of a person, which are to retry it and to say that it needs no more.
 */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { timeText } from "../../kit/format.ts";
import {
  Question,
  QuestionList,
  QuestionRow,
  QuestionText,
} from "../../kit/question.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { toStart } from "../../kit/scroller.ts";
import { stageName } from "../../kit/stage-words.ts";
import { TaskActRefused, useTaskAct } from "./act.tsx";
import { useCommits } from "./changes.tsx";
import { CommitsRow } from "./gate-facts.tsx";
import {
  type AttemptData,
  attemptsAllowed,
  type BlueprintData,
  type TaskData,
} from "./reads.ts";
import { ResolveForm } from "./resolve-form.tsx";
import { RetryButton } from "./retry.tsx";
import { ago, sentence } from "./words.ts";

/** What ended an attempt, in a line. */
function endOf({ check, reason, summary, cut }: AttemptData): string {
  if (check !== undefined) {
    const how = check.timedOut
      ? "ran out of time"
      : check.exitCode === null
        ? "did not end"
        : `exit ${check.exitCode}`;
    return `${check.command} · ${how}`;
  }
  if (reason !== undefined) return reason;
  return cut === undefined
    ? (summary ?? "Nothing was recorded")
    : `Cut at its limit: ${cut.limit}`;
}

/** The attempts of the visit the task failed in, and how many it had. */
function triesOf(task: TaskData, blueprint: BlueprintData | null) {
  const last = task.stageVisits.at(-1);
  const attempts = last?.stage === task.stage ? (last?.attempts ?? []) : [];
  const stage = blueprint?.stages.find(({ name }) => name === task.stage);
  return {
    attempts,
    most: stage && attemptsAllowed(stage.maxAttempts),
  };
}

function Tries(props: {
  readonly attempts: readonly AttemptData[];
  readonly most: number | undefined;
}) {
  const { attempts, most } = props;
  const last = attempts.at(-1);
  if (last === undefined) return null;
  const before = attempts.slice(0, -1);
  return (
    <>
      <QuestionRow
        label="Last attempt"
        text={endOf(last)}
        end={
          most === undefined
            ? `attempt ${attempts.length}`
            : `${attempts.length} of ${most} attempts`
        }
      >
        <QuestionText
          text={[endOf(last), last.check && last.reason]
            .filter((words) => words !== undefined)
            .join("\n")}
        />
      </QuestionRow>
      {before.length > 0 && (
        <QuestionRow label="Before that" text={before.map(endOf).join(", ")}>
          <QuestionList
            items={before.map((one) => ({
              key: String(one.attempt),
              text: `Attempt ${one.attempt}: ${endOf(one)}`,
            }))}
          />
        </QuestionRow>
      )}
    </>
  );
}

/** What failed: the check that stopped the last attempt, or else the stage. */
function Title(props: {
  readonly stage: string | undefined;
  readonly last: AttemptData | undefined;
}) {
  const { stage, last } = props;
  if (stage === undefined) return "Failed";
  const at = <span title={stage}>{stageName(stage)}</span>;
  return last?.outcome === "check-failed" && last.check !== undefined ? (
    <>
      <code>{last.check.name}</code> failed in {at}
    </>
  ) : (
    <>Failed at {at}</>
  );
}

/** One function for every drawing of the form: it moves the rows when the form comes, and not again. */
const intoSight = (form: HTMLElement | null) => {
  if (form !== null) toStart(form);
};

export function FailedQuestion(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
}) {
  const { task, blueprint, now } = props;
  const [resolving, setResolving] = useState(false);
  const acting = useTaskAct(task);
  const commits = useCommits(task) ?? [];
  const { attempts, most } = triesOf(task, blueprint);
  const at = task.finishedAt ?? task.statusSince;
  const branch = task.repositories[0]?.branch;
  const reason = sentence(task.failureReason ?? "The log gives no reason");
  return (
    <Question
      label="Task failed"
      tone="fail"
      title={<Title stage={task.stage} last={attempts.at(-1)} />}
      when={at === undefined ? undefined : ago(at, now)}
      since={at === undefined ? undefined : timeText(at)}
      refused={
        acting.refused === undefined ? undefined : (
          <TaskActRefused acting={acting} />
        )
      }
      actions={
        <>
          <Button
            aria-expanded={resolving}
            onClick={() => setResolving((open) => !open)}
          >
            Mark resolved
          </Button>
          <RetryButton
            task={task.id}
            acting={acting}
            look="primary"
            icon={<RecordIcon name="again" />}
            text="Retry"
          />
        </>
      }
    >
      {resolving && (
        // At the top of the rows, which may be scrolled when it opens.
        <div ref={intoSight}>
          <ResolveForm task={task} acting={acting} />
        </div>
      )}
      <QuestionRow label="Reason" text={reason}>
        <QuestionText text={reason} />
      </QuestionRow>
      <Tries attempts={attempts} most={most} />
      {commits.length > 0 ? (
        <CommitsRow label="Kept" commits={commits} />
      ) : (
        branch !== undefined && (
          <QuestionRow label="Kept" text={<code>{branch}</code>} />
        )
      )}
    </Question>
  );
}
