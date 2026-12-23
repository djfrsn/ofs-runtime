/** Beside what happened to a task: the facts about it, and its path through the blueprint. */
import { useState } from "react";
import { timeText } from "../../kit/format.ts";
import { Link } from "../../kit/link.tsx";
import {
  FactCode,
  FactNote,
  type FactRow,
  FactRows,
  PathList,
  SideCard,
  SideTabs,
} from "../../kit/record.tsx";
import { Text } from "../../kit/text.tsx";
import { pathOf } from "./path.ts";
import type { BlueprintData, TaskData } from "./reads.ts";
import { short, StatePill } from "./state.tsx";
import {
  ago,
  costNote,
  costText,
  durationText,
  startedByWords,
} from "./words.ts";

/** Where the task is: its stage under the scopes around it, and how often it tried and came there. */
function placeFacts(task: TaskData, blueprint: BlueprintData | null) {
  const { scopes, stage } = task.position;
  if (stage === undefined) return [];
  const rows: FactRow[] = [
    {
      label: "Stage",
      value: <FactCode text={[...scopes, stage].join(" › ")} />,
    },
  ];
  const limits = blueprint?.stages.find(({ name }) => name === stage);
  const turn = task.turnInProgress;
  if (turn !== undefined)
    rows.push({
      label: "Attempt",
      value:
        limits === undefined
          ? String(turn.attempt)
          : `${turn.attempt} of ${limits.maxAttempts}`,
    });
  const visits = task.visits[stage];
  if (visits !== undefined)
    rows.push({
      label: "Visits",
      value: (
        <>
          <FactCode text={stage} /> {visits}
          {limits === undefined ? "" : ` of ${limits.maxVisits}`}
        </>
      ),
    });
  return rows;
}

/** Who works on it and where the work is: the last worker and its model, the branch, the pull request. */
function workFacts(task: TaskData) {
  const rows: FactRow[] = [];
  const last = task.stageVisits.findLast(({ worker }) => worker !== undefined);
  if (last?.worker !== undefined)
    rows.push({ label: "Worker", value: <FactCode text={last.worker} /> });
  if (last?.model !== undefined)
    rows.push({ label: "Model", value: <FactCode text={last.model} /> });
  const [first, ...others] = task.repositories;
  if (first !== undefined)
    rows.push({ label: "Branch", value: <FactCode text={first.branch} /> });
  if (others.length > 0)
    rows.push({
      label: "Repos",
      value: (
        <FactCode
          text={task.repositories.map((one) => one.repository).join(", ")}
        />
      ),
    });
  const { delivery } = task;
  if (delivery !== undefined)
    rows.push({
      label: "Pull request",
      value: (
        <Link
          small
          text={`#${delivery.number}${delivery.draft ? " (draft)" : ""}`}
          to={{ kind: "outside", url: delivery.url }}
        />
      ),
    });
  return rows;
}

/** The definition it runs under, and what it cost. */
function costFacts(task: TaskData) {
  const rows: FactRow[] = [];
  if (task.factoryDigest !== undefined)
    rows.push({
      label: "Definition",
      value: (
        <>
          <FactCode text={short(task.factoryDigest)} />
          {task.holds?.some(({ kind }) => kind === "factory-changed") && (
            <FactNote text=" · changed since" />
          )}
        </>
      ),
    });
  const cost = costText(task.cost);
  if (cost === undefined) return rows;
  const note = costNote(task.cost);
  rows.push({
    label: task.finishedAt === undefined ? "Cost so far" : "Cost",
    value: (
      <>
        {cost}
        {note !== "" && <FactNote text={` · ${note}`} />}
      </>
    ),
  });
  return rows;
}

/** When it began and ended. */
function timeFacts(task: TaskData, now: string) {
  const rows: FactRow[] = [
    {
      label: "Started",
      value: (
        <span title={timeText(task.createdAt)}>{ago(task.createdAt, now)}</span>
      ),
    },
  ];
  if (task.finishedAt !== undefined)
    rows.push({
      label: task.status === "cancelled" ? "Cancelled" : "Ended",
      value: (
        <span title={timeText(task.finishedAt)}>
          {ago(task.finishedAt, now)} · {durationText(task.durationMs)}
        </span>
      ),
    });
  return rows;
}

/** The rows of the facts card. A fact the server does not give has no row. */
function factsOf(
  task: TaskData,
  blueprint: BlueprintData | null,
  now: string,
): FactRow[] {
  const who = startedByWords(task);
  return [
    { label: "Status", value: <StatePill task={task} /> },
    ...(who === undefined ? [] : [{ label: "Started by", value: who }]),
    ...placeFacts(task, blueprint),
    ...workFacts(task),
    ...costFacts(task),
    ...timeFacts(task, now),
  ];
}

export function Side(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
}) {
  const { task, blueprint, now } = props;
  const [shown, setShown] = useState("metadata");
  return (
    <>
      <SideCard>
        <SideTabs
          label="About this task"
          shown={shown}
          onShow={setShown}
          tabs={[
            { id: "artifacts", label: "Artifacts" },
            {
              id: "metadata",
              label: "Metadata",
              content: <FactRows rows={factsOf(task, blueprint, now)} />,
            },
          ]}
        />
      </SideCard>
      <SideCard title="Path through the blueprint">
        {blueprint === null ? (
          <Text
            look="note"
            text="Not available: the factory's files cannot be read, or do not validate."
          />
        ) : (
          <PathList steps={pathOf(task, blueprint)} />
        )}
      </SideCard>
      {task.status === "completed" && (
        <SideCard title="Scorers">
          <Text
            look="note"
            text="Not built yet: nothing scores a task that completed."
          />
        </SideCard>
      )}
    </>
  );
}
