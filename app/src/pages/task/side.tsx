/** Beside what happened to a task: the facts about it, and its path through the blueprint. */
import { ModelName, RanOn } from "../../kit/agent-mark.tsx";
import { hoursText, timeText, tookText } from "../../kit/format.ts";
import {
  FactCode,
  FactName,
  FactNote,
  FactReason,
  type FactRow,
  FactRows,
  SideCard,
  SideTabs,
} from "../../kit/record.tsx";
import { looksFinishedFacts } from "./looks-finished.tsx";
import {
  checkpointFacts,
  gatesAnswered,
  useCheckpoints,
} from "./checkpoints.tsx";
import { useCourseFacts } from "./course-facts.tsx";
import type { ElapsedView } from "./elapsed-view.ts";
import { guaranteeFacts } from "./guarantees.tsx";
import { firstStage, isStarting } from "./path.ts";
import { PathCard } from "./path-card.tsx";
import { Artifacts, PullFact } from "./pull-live.tsx";
import { sideOf, type TaskSide, usualSide, useTaskPlace } from "./place.ts";
import { attemptsAllowed, type BlueprintData, type TaskData } from "./reads.ts";
import { EndPills, short } from "./state.tsx";
import type { ShownStages } from "./shown-stages.ts";
import type { SmallSteps } from "./small-steps.ts";
import { startedBy } from "./started.tsx";
import { cancelledBy, settledFacts, steppedInFacts } from "./stepped-in.tsx";
import { ago, costNote, costText, durationText } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";
import { useCameAt, useClock } from "../../shell/clock.ts";

/** How often the stage was tried: of the turn under way, or else of its last visit. */
function attemptFact(
  task: TaskData,
  stage: string,
  most: number | undefined,
): FactRow | undefined {
  const of = most === undefined ? "" : ` of ${most}`;
  const turn = task.turnInProgress;
  if (turn !== undefined)
    return { label: "Attempt", value: `${turn.attempt}${of}` };
  const last = task.stageVisits.findLast((visit) => visit.stage === stage);
  const tried = last?.attempts?.length ?? 0;
  return tried === 0
    ? undefined
    : { label: "Attempts", value: `${tried}${of}` };
}

/** Where the task is: its stage under the scopes around it, and how often it tried and came there. */
function placeFacts(task: TaskData, blueprint: BlueprintData | null) {
  const { scopes, stage } = task.position;
  if (isStarting(task)) return [{ label: "Stage", value: "Start" }];
  if (stage === undefined || task.status === "queued") return [];
  const rows: FactRow[] = [
    {
      label: "Stage",
      value: (
        <FactCode
          text={[...scopes, stage].map(stageName).join(" › ")}
          detail={[...scopes, stage].join(" › ")}
        />
      ),
    },
  ];
  const limits = blueprint?.stages.find(({ name }) => name === stage);
  const attempt = attemptFact(
    task,
    stage,
    limits && attemptsAllowed(limits.maxAttempts),
  );
  if (attempt !== undefined) rows.push(attempt);
  const visits = task.visits[stage];
  if (visits !== undefined)
    rows.push({
      label: "Visits",
      value: (
        <>
          <FactCode text={stageName(stage)} detail={stage} /> {visits}
          {limits === undefined ? "" : ` of ${limits.maxVisits}`}
        </>
      ),
    });
  return rows;
}

/** A task that waits for a runner: its place among those that wait, where the server says it. */
function queueFacts(task: TaskData): FactRow[] {
  const { status, queue } = task;
  if (status !== "queued") return [];
  return [
    ...(queue === undefined
      ? []
      : [
          {
            label: "Queue",
            value: `Position ${queue.position} of ${queue.of}`,
          },
        ]),
    {
      label: "Runner",
      value: `This machine · ${task.runtimeAlive ? "online" : "offline"}`,
    },
  ];
}

/** The gates a person answered, while the task still goes on. */
function gateFacts(
  task: TaskData,
  gates: NonNullable<TaskData["answeredGates"]>,
): FactRow[] {
  const held = (task.holds?.length ?? 0) > 0;
  if (task.status !== "running" || held || gates.length === 0) return [];
  return [
    {
      label: "Gate answers",
      value: gates.map((gate, at) => (
        <span key={gate.id}>
          {at > 0 && ", "}
          <FactCode text={gate.gate} />
          {gate.choice === undefined ? "" : ` · ${gate.choice}`}
          {` by ${gate.actor?.name ?? gate.answerer ?? "someone"}`}
        </span>
      )),
    },
  ];
}

/** The worker and its model: of the last visit, or of the first stage before any has begun. */
function workerFacts(task: TaskData, blueprint: BlueprintData | null) {
  const rows: FactRow[] = [];
  const last =
    task.stageVisits.findLast(({ worker }) => worker !== undefined) ??
    (task.stageVisits.length === 0 ? firstStage(blueprint) : undefined);
  if (last?.worker !== undefined)
    rows.push({ label: "Worker", value: <FactCode text={last.worker} /> });
  if (last?.model !== undefined && task.status !== "queued")
    rows.push({
      label: "Model",
      value:
        "adapter" in last && last.adapter !== undefined ? (
          <RanOn adapter={last.adapter} model={last.model} />
        ) : (
          <ModelName id={last.model} />
        ),
    });
  return rows;
}

/** How an agent came to the branch the task took, in a line. */
function choiceWords(
  choice: NonNullable<NonNullable<TaskData["branches"]>["choice"]>,
): string {
  if (choice.problem !== undefined)
    return `No agent's choice · ${choice.problem}`;
  return [
    "Agent's choice",
    ...(choice.use === "pending" ? ["pending"] : []),
    ...(choice.use === "new" ? ["new"] : []),
    ...(choice.why === undefined ? [] : [choice.why]),
  ].join(" · ");
}

/** The branch the task took, who chose it when an agent did, and the one it lands in: what is known of them. */
function takenFacts({ branches }: TaskData): FactRow[] {
  if (branches === undefined) return [];
  const { from, landsIn, choice } = branches;
  const reason = choice !== undefined && (
    <FactReason icon="workers" text={choiceWords(choice)} />
  );
  // Until the agent has chosen nobody knows either branch.
  if (choice?.use === "pending") return [{ label: "Branch", value: reason }];
  const rows: FactRow[] = [];
  if (from !== undefined || choice !== undefined)
    rows.push({
      label: "Branch",
      value: (
        <>
          {from !== undefined && <FactCode text={from} />}
          {reason}
        </>
      ),
    });
  if (landsIn !== undefined)
    rows.push({ label: "Lands in", value: <FactCode text={landsIn} /> });
  return rows;
}

/** The task's own branch, which the work is on; a task that has not begun has none yet. */
function branchFacts(task: TaskData, blueprint: BlueprintData | null) {
  const [repo, ...others] = task.repositories;
  if (repo === undefined || task.status === "queued") return [];
  const first = firstStage(blueprint);
  const rows: FactRow[] = [
    {
      label: "Task branch",
      value:
        isStarting(task) && first !== undefined ? (
          <FactNote
            text={`Created when ${stageName(first.name)} starts`}
            detail={first.name}
          />
        ) : (
          <FactName text={repo.branch} end={task.id} of="the task branch" />
        ),
    },
  ];
  if (others.length > 0)
    rows.push({
      label: "Repos",
      value: (
        <FactCode
          text={task.repositories.map((one) => one.repository).join(", ")}
        />
      ),
    });
  return rows;
}

/** Who works on it and where the work is: the worker, the repository, the branch, the pull request. */
function workFacts(task: TaskData, blueprint: BlueprintData | null) {
  const [repo] = task.repositories;
  const where: FactRow[] =
    repo !== undefined && task.stageVisits.length === 0
      ? [
          {
            label: "Repository",
            value: <FactName text={repo.repository} of="the repository" />,
          },
        ]
      : [];
  const who = workerFacts(task, blueprint);
  // As the design has them: a task that waits says where it will work before who will.
  const rows =
    task.status === "queued" ? [...where, ...who] : [...who, ...where];
  rows.push(...takenFacts(task), ...branchFacts(task, blueprint));
  const { delivery } = task;
  if (delivery !== undefined)
    rows.push({
      label: "Pull request",
      value: <PullFact task={task} delivery={delivery} />,
    });
  return rows;
}

/** The time of the turns that ended, and of the one that runs: it goes up while one watches. */
function TimeSoFar(props: {
  readonly ms: number;
  readonly startedAt: string;
  readonly now: string;
  readonly cameAt: number;
}) {
  const at = useClock(props.now, props.cameAt);
  return tookText(props.ms + Math.max(0, at - Date.parse(props.startedAt)));
}

/** How long its agents worked, which is not how long it took: `Ended` says that. None without a time. */
function agentTimeFact(
  task: TaskData,
  now: string,
  cameAt: number,
): FactRow | undefined {
  const { agentTime, turnInProgress: turn } = task;
  const label = "Agent time";
  const runs = turn?.runtimeAlive === true;
  if (runs && (agentTime?.notRecorded ?? 0) === 0)
    return {
      label,
      value: (
        <TimeSoFar
          ms={agentTime?.ms ?? 0}
          startedAt={turn.startedAt}
          now={now}
          cameAt={cameAt}
        />
      ),
    };
  if (agentTime === undefined || agentTime.ms === null) return undefined;
  const { ms, notRecorded } = agentTime;
  if (notRecorded === 0) return { label, value: hoursText(ms) };
  const silent = notRecorded === 1 ? "one turn" : `${notRecorded} turns`;
  return {
    label,
    value: (
      <>
        {"≥ "}
        {runs ? (
          <TimeSoFar
            ms={ms}
            startedAt={turn.startedAt}
            now={now}
            cameAt={cameAt}
          />
        ) : (
          hoursText(ms)
        )}
        <FactNote text={` · ${silent} recorded no time`} />
      </>
    ),
  };
}

/** Whether an agent works on it and no turn of its has ended: a turn's cost is known at its end. */
const inFirstTurn = ({ turnInProgress, cost }: TaskData) =>
  turnInProgress !== undefined &&
  cost.reported + cost.estimated + cost.notReported === 0;

/** The definition it runs under, what it cost, and how long its agents worked. */
function costFacts(task: TaskData, now: string, cameAt: number) {
  const rows: FactRow[] = [];
  if (task.factoryDigest !== undefined)
    rows.push({
      label: "Definition",
      value: (
        <>
          <FactCode text={short(task.factoryDigest)} />
          {task.factoryNow !== undefined && (
            <FactNote
              text={` · older than the present files (${short(task.factoryNow)})`}
            />
          )}
        </>
      ),
    });
  const cost = costText(task.cost);
  const note = costNote(task.cost);
  if (inFirstTurn(task))
    rows.push({
      label: "Cost so far",
      value: <FactNote text="After the first turn" />,
    });
  else if (cost !== undefined)
    rows.push({
      label: task.finishedAt === undefined ? "Cost so far" : "Cost",
      value: (
        <>
          {cost}
          {note !== "" && <FactNote text={` · ${note}`} />}
        </>
      ),
    });
  const agentTime = agentTimeFact(task, now, cameAt);
  if (agentTime !== undefined) rows.push(agentTime);
  return rows;
}

/** When it began and ended. */
function timeFacts(task: TaskData, now: string) {
  const by = cancelledBy(task);
  const rows: FactRow[] = [
    {
      label: task.status === "queued" ? "Queued" : "Started",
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
          {by !== undefined && `by ${by} · `}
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
  cameAt: number,
  /** What other reads than the task's own say of it. */
  read: Readonly<
    Record<"course" | "checkpoints" | "answers", readonly FactRow[]>
  >,
): FactRow[] {
  const who = startedBy(task);
  return [
    {
      label: "Status",
      value: <EndPills task={task} />,
    },
    ...(who === undefined ? [] : [{ label: "Started by", value: who }]),
    ...queueFacts(task),
    ...placeFacts(task, blueprint),
    ...read.checkpoints,
    ...guaranteeFacts(task),
    ...workFacts(task, blueprint),
    ...read.course,
    ...costFacts(task, now, cameAt),
    ...steppedInFacts(task),
    ...read.answers,
    ...timeFacts(task, now),
    ...settledFacts(task, now),
    ...looksFinishedFacts(task),
  ];
}

export function Side(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
  readonly small: SmallSteps;
  readonly stages: ShownStages;
  readonly elapsed: ElapsedView;
}) {
  const { task, blueprint, now } = props;
  // An address that leads to anything that is opened from the list opens the list.
  const usual = usualSide(task);
  const [place, go] = useTaskPlace(task.factory.id, task.id, usual);
  // The tab of the facts may be opened long after the answer came.
  const cameAt = useCameAt(now);
  const course = useCourseFacts(task, now);
  const checkpoints = useCheckpoints(task);
  return (
    <>
      <SideCard>
        <SideTabs
          label="About this task"
          shown={sideOf(place, usual)}
          onShow={(side: TaskSide) => {
            if (side !== sideOf(place, usual))
              go({ view: place.view, doc: place.doc, side });
          }}
          tabs={[
            {
              id: "artifacts",
              label: "Artifacts",
              content: <Artifacts task={task} now={now} />,
            },
            {
              id: "metadata",
              label: "Metadata",
              content: (
                <FactRows
                  rows={factsOf(task, blueprint, now, cameAt, {
                    course,
                    checkpoints: checkpointFacts(checkpoints),
                    answers: gateFacts(task, gatesAnswered(checkpoints, task)),
                  })}
                />
              ),
            },
          ]}
        />
      </SideCard>
      <PathCard
        task={task}
        blueprint={blueprint}
        small={props.small}
        stages={props.stages}
        elapsed={props.elapsed}
      />
    </>
  );
}
