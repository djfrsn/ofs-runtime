/**
 * What a visit came to, as one card (`kit/stage-summary.tsx`): the outcome, the facts, and who did
 * it. While the stage is at work its first line says what is running now, in the words of the task's
 * own state. It takes a visit by its number, so that the same block can stand elsewhere.
 */
import { useQuery } from "@tanstack/react-query";
import { RanOn } from "../../kit/agent-mark.tsx";
import { AgentText } from "../../kit/agent-text.tsx";
import { LineCounts } from "../../kit/commits.tsx";
import { Link } from "../../kit/link.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import { FindingsClosed } from "../../kit/review-round.tsx";
import { type ByPart, StageSummary } from "../../kit/stage-summary.tsx";
import { WorkerIcon } from "../../kit/worker-icon.tsx";
import { stageName, workerName } from "../../kit/stage-words.ts";
import { Markdown } from "../../markdown.tsx";
import { useServices } from "../../shell/services.ts";
import { mapQuery } from "../workers/reads.ts";
import { lookOfWorker } from "../workers/words.ts";
import { deliveryWords } from "./course-delivery.tsx";
import { Findings } from "./course-review.tsx";
import type {
  CourseVisitData,
  DeliveryData,
  ReviewData,
  VisitDepthData,
} from "./depth-reads.ts";
import { plural } from "./event-parts.ts";
import { LastThoughtOf } from "./last-thought.tsx";
import { taskPlaceAddress } from "./place.ts";
import { ChecksFact, PullFact } from "./pull-live.tsx";
import type { AnsweredGateData, TaskData, VisitData } from "./reads.ts";
import { visitRows } from "./rows.ts";
import { StageNow } from "./stage-now.tsx";
import type { VisitFilesData } from "./visit-data.ts";
import { answererOf, type StageKind, workedIn } from "./visit-kind.ts";
import type { Asked } from "./visit-left.tsx";
import { exitWords, isGood } from "./visit-own.tsx";
import { costText } from "./words.ts";

type Summary = Parameters<typeof StageSummary>[0];

const Read = ({ text }: { readonly text: string }) => (
  <AgentText>
    <Markdown text={text} inCard />
  </AgentText>
);

/** The worker by its icon and its name; the name alone where the icon is not to be had. */
function WorkerSaid(props: {
  readonly factory: string;
  readonly worker: string;
}) {
  const { factory, worker } = props;
  const { ask } = useServices();
  const { data } = useQuery({ ...mapQuery(ask, factory), retry: false });
  const known = data?.workers.find(({ id }) => id === worker);
  return (
    <>
      {known !== undefined && (
        <WorkerIcon look={lookOfWorker(factory, known)} size={16} />
      )}
      {workerName(worker)}
    </>
  );
}

/** The model, the worker and the cost, of a visit an agent worked in. */
function byAgent(task: TaskData, visit: VisitData): ByPart[] {
  const { adapter, model, worker, cost, endedAt } = visit;
  const spent =
    costText(cost) ?? (endedAt === undefined ? undefined : "cost not reported");
  return [
    ...(adapter === undefined || model === undefined
      ? []
      : [{ id: "model", said: <RanOn adapter={adapter} model={model} /> }]),
    ...(worker === undefined
      ? []
      : [
          {
            id: "worker",
            said: <WorkerSaid factory={task.factory.id} worker={worker} />,
          },
        ]),
    ...(spent === undefined ? [] : [{ id: "cost", said: spent }]),
  ];
}

const filesFact = (files: VisitFilesData | null | undefined) =>
  files == null || files.count === 0
    ? []
    : [
        {
          label: "Files",
          value: (
            <>
              {files.count.toLocaleString("en-US")} <LineCounts {...files} />
            </>
          ),
        },
      ];

/** What an attempt that was not accepted ended with, where the agent left no summary. */
function endOfAttempts(task: TaskData, n: number, now: string) {
  const row = visitRows(task, now)[n - 1];
  const attempts = row?.entries.flatMap((entry) =>
    entry.kind === "workers" ? entry.attempts : [],
  );
  const last = attempts?.at(-1);
  if (last?.end !== "fail") return undefined;
  return (
    <>
      {last.words}
      {last.code !== undefined && (
        <>
          {" "}
          <code>{last.code}</code>
        </>
      )}
      {last.detail !== undefined && ` ${last.detail}`}
    </>
  );
}

function ofReview(task: TaskData, review: ReviewData): Summary {
  const { verdict, skipped, findings, criteria, posted, postFailed } = review;
  if (skipped !== undefined) return { lead: `Review skipped: ${skipped}` };
  const met = criteria.filter((one) => one.met).length;
  return {
    ...(verdict !== undefined && {
      lead: verdict === "approved" ? "Approved" : "Changes requested",
      mark: verdict === "approved" ? ("good" as const) : ("bad" as const),
      facts: [
        ...(criteria.length === 0
          ? []
          : [{ label: "Criteria", value: `${met} of ${criteria.length} met` }]),
        { label: "Findings", value: String(findings.length) },
        ...(posted === undefined
          ? []
          : [
              {
                label: "Posted",
                value: (
                  <Link
                    small
                    text={`With ${plural(posted.comments, "comment")}`}
                    to={{ kind: "outside", url: posted.url }}
                  />
                ),
              },
            ]),
        ...(postFailed === undefined
          ? []
          : [{ label: "Not posted", value: postFailed.reason }]),
      ],
    }),
    ...(findings.length > 0 && {
      list: (
        <FindingsClosed>
          <Findings task={task} findings={findings} />
        </FindingsClosed>
      ),
    }),
  };
}

function ofDelivery(task: TaskData, delivery: DeliveryData): Summary {
  const { failed, pullRequest: pull } = delivery;
  const words = stageName(deliveryWords(delivery, ""));
  return {
    lead: failed === undefined ? words : `${words}: ${failed.reason}`,
    mark: failed === undefined ? undefined : "bad",
    facts:
      pull === undefined
        ? []
        : [
            {
              label: "State",
              value: <PullFact task={task} delivery={pull} />,
            },
            { label: "CI", value: <ChecksFact task={task} delivery={pull} /> },
          ],
  };
}

function ofCommand(command: NonNullable<CourseVisitData["command"]>): Summary {
  const last = command.runs.at(-1);
  if (last?.endedAt === undefined) return {};
  const good = isGood(last);
  return {
    lead: (
      <>
        <code>{command.command}</code> {good ? "succeeded" : "failed"} ·{" "}
        {exitWords(last)}
      </>
    ),
    mark: good ? "good" : "bad",
    ...(last.reason !== undefined && {
      facts: [{ label: "Reason", value: last.reason }],
    }),
  };
}

function ofAnswer(gate: AnsweredGateData, asked: Asked | undefined): Summary {
  const { choice, text = "" } = gate;
  return {
    lead: asked?.question && <Read text={asked.question} />,
    facts: [
      {
        label: "Answer",
        value:
          choice === undefined ? text.trim() || "Answered" : stageName(choice),
      },
      ...(choice === undefined || text.trim() === ""
        ? []
        : [{ label: "Note", value: <Read text={text} /> }]),
    ],
  };
}

interface SummaryProps {
  readonly task: TaskData;
  readonly now: string;
  readonly n: number;
  readonly end: StageEnd;
  readonly kind: StageKind;
  readonly course: CourseVisitData | undefined;
  readonly depth: VisitDepthData | null | undefined;
  readonly files: VisitFilesData | null | undefined;
  readonly gate: AnsweredGateData | undefined;
  readonly asked: Asked | undefined;
}

/** What the visit came to, once it has ended or for as far as it got. */
function outcomeOf(props: SummaryProps, visit: VisitData): Summary {
  const { task, kind, course, gate, asked, files } = props;
  if (kind === "review" && course?.review !== undefined)
    return ofReview(task, course.review);
  if (kind === "delivery" && course?.delivery !== undefined)
    return ofDelivery(task, course.delivery);
  if (kind === "command" && course?.command !== undefined)
    return ofCommand(course.command);
  if (kind === "answer" && gate !== undefined) return ofAnswer(gate, asked);
  const said = visit.attempts?.findLast(
    ({ summary }) => (summary ?? "").trim() !== "",
  )?.summary;
  return {
    lead:
      said === undefined ? (
        endOfAttempts(task, props.n, props.now)
      ) : (
        <Read text={said} />
      ),
    facts: filesFact(files),
  };
}

/** The question the visit waits at, and the way to where it is answered. */
function Waits({
  task,
  stage,
}: {
  readonly task: TaskData;
  readonly stage: string;
}) {
  const gate = task.openGates.findLast((one) => one.stage === stage);
  if (gate === undefined) return null;
  return (
    <>
      <Read text={gate.question} />
      <Link
        text="Answer it on the task"
        to={{
          kind: "inside",
          path: taskPlaceAddress(task.factory.id, task.id),
        }}
      />
    </>
  );
}

const AT_WORK: ReadonlySet<StageEnd> = new Set<StageEnd>([
  "run",
  "paused",
  "held",
]);

export function VisitSummary(props: SummaryProps) {
  const { task, now, n, end, kind, gate, depth } = props;
  const visit = task.stageVisits[n - 1];
  if (visit === undefined) return null;
  const outcome = outcomeOf(props, visit);
  const lead = AT_WORK.has(end) ? (
    <StageNow task={task} now={now} />
  ) : end === "wait" ? (
    <Waits task={task} stage={visit.stage} />
  ) : (
    outcome.lead
  );
  const who = gate === undefined ? undefined : answererOf(gate);
  const person = kind === "answer" && who !== undefined;
  const byWorker = workedIn(visit, depth);
  return (
    <StageSummary
      {...outcome}
      lead={lead}
      quote={
        end === "run" && byWorker && <LastThoughtOf task={task} n={n} here />
      }
      mark={lead === outcome.lead ? outcome.mark : undefined}
      by={
        person
          ? [{ id: "person", said: who }]
          : byWorker
            ? byAgent(task, visit)
            : []
      }
      byIcon={person ? "person" : undefined}
    />
  );
}
