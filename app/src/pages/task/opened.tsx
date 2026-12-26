/**
 * A stage of what happened, opened in place: what is shown is chosen by what the task recorded of
 * it, never by the stage's name, which can be any. A review, a delivery, a command and a person's
 * answer each say what is theirs; any other stage is an agent's work. What the record does not have
 * is left out, and the stage's own page has the rest.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { isPaused } from "../../data/under-way.ts";
import { AgentText } from "../../kit/agent-text.tsx";
import { firstWords } from "../../kit/first-words.ts";
import type { PullState, ShownPull } from "../../kit/pull-mark.tsx";
import {
  type BlockFact,
  BlockFail,
  BlockModel,
  BlockPerson,
  BlockSize,
  BlockWorker,
  StageBlock,
  type StageBlockProps,
  StageBlockRow,
} from "../../kit/stage-open.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { Markdown } from "../../markdown.tsx";
import { useServices } from "../../shell/services.ts";
import { askedWords } from "./asked-words.ts";
import { type CommitData, countText, filesOf } from "./changes-reads.ts";
import { useCommits } from "./changes.tsx";
import { reopenedBy } from "./course-fold.ts";
import { baseName, isBlocker } from "./course-review.tsx";
import { failed, runWords } from "./course-wait.tsx";
import {
  type CommandData,
  courseQuery,
  type CourseVisitData,
  type DeliveryData,
  type ReviewData,
} from "./depth-reads.ts";
import { findingWords } from "./finding-words.ts";
import { RunningThought } from "./last-thought.tsx";
import { taskPlaceAddress } from "./place.ts";
import { useIsLatest } from "./pull-live.tsx";
import { type LivePull, useLivePull } from "./pull-reads.ts";
import { useOld, useShownPull } from "./pull-shown.ts";
import { noCount } from "./pull-words.ts";
import type { AnsweredGateData, TaskData, VisitData } from "./reads.ts";
import { attemptEnd, summaryOf } from "./rows.ts";
import { useWorkerLooks } from "./worker-looks.ts";
import { between, costText, durationText } from "./words.ts";

/** What of a block says what happened, without the stage it is of. */
type Said = Omit<StageBlockProps, "name" | "to">;

/** The rows that say something. */
const factsOf = (
  ...facts: readonly (BlockFact | undefined | false)[]
): BlockFact[] => facts.filter((fact) => fact !== undefined && fact !== false);

const pageOf = (task: TaskData, n: number) =>
  taskPlaceAddress(task.factory.id, task.id, { stage: n });

// --- A review -------------------------------------------------------------------------------------

const VERDICTS = {
  approved: { lead: "Approved", mark: "ok" },
  changes_requested: { lead: "Changes requested", mark: "fail" },
} as const;

/** Those that block first, else as the reviewer has them. */
const inOrder = (findings: ReviewData["findings"]) => [
  ...findings.filter(isBlocker),
  ...findings.filter((finding) => !isBlocker(finding)),
];

/** The model that reviewed: the one the log assigned, else the one the visit ran on. */
function reviewerOf(review: ReviewData, visit: VisitData | undefined) {
  const { adapter, model } = visit ?? {};
  return (
    review.reviewer ??
    visit?.reviewer ??
    (model === undefined ? undefined : { adapter, model })
  );
}

function ofReview(review: ReviewData, visit: VisitData | undefined): Said {
  const { verdict, skipped, criteria, findings } = review;
  if (skipped !== undefined)
    return {
      lead: "Review skipped",
      facts: factsOf(
        skipped.trim() !== "" && { label: "Reason", value: skipped },
      ),
    };
  const reviewer = reviewerOf(review, visit);
  const met = criteria.filter((one) => one.met).length;
  const blocking = findings.filter(isBlocker).length;
  return {
    ...(verdict !== undefined && VERDICTS[verdict]),
    facts: factsOf(
      criteria.length > 0 && {
        label: "Criteria",
        value: `${met} of ${criteria.length} met`,
      },
      findings.length > 0 && {
        label: "Findings",
        value:
          blocking === 0 ? (
            findings.length
          ) : (
            <>
              {findings.length} · <BlockFail>{blocking} blocking</BlockFail>
            </>
          ),
      },
    ),
    findings: inOrder(findings).map((finding, at) => {
      const { file, line, description } = finding;
      return {
        id: `${at} ${file}:${line}`,
        title: findingWords(description).title,
        place: line > 0 ? `${baseName(file)}:${line}` : baseName(file),
        blocks: isBlocker(finding),
      };
    }),
    by: {
      model: reviewer && <BlockModel {...reviewer} />,
      cost: visit && costText(visit.cost),
    },
  };
}

// --- A delivery -----------------------------------------------------------------------------------

/** How it stands, in a word; how its checks stand has a row of its own. */
const STATES = {
  draft: "Draft",
  open: "Open",
  running: "Open",
  failed: "Open",
  ready: "Open",
  merged: "Merged",
  closed: "Closed",
} satisfies Record<PullState, string>;

/** How the checks of the pull request stand; nothing where it has none. */
function ciFact(
  live: LivePull,
  pull: ShownPull,
  old: string | undefined,
): BlockFact | undefined {
  const label = "CI";
  const reading = live.pull?.reading;
  if (reading === undefined)
    return {
      label,
      value: live.problem === undefined ? "Reading…" : "Not read",
    };
  const none = noCount(reading);
  if (none !== undefined)
    return none === "Pending" ? { label, value: none } : undefined;
  const { list = [], unread = 0 } = pull.checks ?? {};
  const counted = list.filter(({ skipped }) => skipped !== true);
  const passed = counted.filter(({ look }) => look === "ok").length;
  const all = counted.length + unread;
  const age = live.problem === undefined ? old : "not up to date";
  return {
    label,
    mark: counted.some(({ look }) => look === "fail")
      ? "fail"
      : passed === all
        ? "ok"
        : undefined,
    value: `${passed} of ${all} passed${age === undefined ? "" : ` · ${age}`}`,
  };
}

/** The look at the target that stopped the delivery, where nothing was pushed after it. */
function stopFact(delivery: DeliveryData): BlockFact | undefined {
  const last = delivery.syncs.at(-1);
  if (last === undefined || delivery.pushed !== undefined) return undefined;
  const base = last.base ?? delivery.base ?? "the target";
  if (last.outcome === "conflict")
    return {
      label: "Conflict",
      mark: "fail",
      value: `${last.conflictCount} ${last.conflictCount === 1 ? "file" : "files"} with ${base}`,
    };
  return last.outcome === "merged" || last.outcome === "current"
    ? undefined
    : {
        label: "Update",
        mark: "fail",
        value: last.reason ?? `${last.outcome}, from ${base}`,
      };
}

interface DeliveredProps {
  readonly name: string;
  readonly to: string;
  readonly task: TaskData;
  readonly n: number;
  readonly delivery: DeliveryData;
  /** Its agent may have a turn, to resolve a conflict. */
  readonly quote: ReactNode;
}

function Pulled(
  props: DeliveredProps & {
    readonly pull: NonNullable<DeliveryData["pullRequest"]>;
  },
) {
  const { name, to, task, n, delivery, quote, pull } = props;
  const live = useLivePull(task, pull.url);
  const shown = useShownPull(live, pull);
  const old = useOld(live);
  // How the checks stand now is said of the delivery that left the pull request as it is.
  const latest = useIsLatest(task, pull.url, n);
  return (
    <StageBlockRow
      name={name}
      to={to}
      pull={shown.state}
      lead={`#${shown.number}${shown.title ? ` ${shown.title}` : ""}`}
      quote={quote}
      facts={factsOf(
        { label: "State", value: STATES[shown.state] },
        latest && ciFact(live, shown, old),
        stopFact(delivery),
        delivery.failed && {
          label: "Failed",
          mark: "fail",
          value: delivery.failed.reason || delivery.failed.cause,
        },
      )}
    />
  );
}

/** A delivery that left no pull request: why, or how far it came. */
function ofUndelivered(delivery: DeliveryData, ended: boolean): Said {
  const { failed: failure, pushed } = delivery;
  const facts = factsOf(stopFact(delivery));
  if (failure !== undefined)
    return { lead: failure.reason || failure.cause, mark: "fail", facts };
  if (pushed !== undefined) return { lead: `Pushed ${pushed.branch}`, facts };
  if (facts.length > 0) return { lead: "Not delivered", mark: "fail", facts };
  return { lead: ended ? "No pull request" : "Delivering" };
}

function Delivered(props: DeliveredProps) {
  const { name, to, task, n, delivery, quote } = props;
  const ended = task.stageVisits[n - 1]?.endedAt !== undefined;
  return delivery.pullRequest === undefined ? (
    <StageBlockRow
      name={name}
      to={to}
      {...ofUndelivered(delivery, ended)}
      quote={quote}
    />
  ) : (
    <Pulled {...props} pull={delivery.pullRequest} />
  );
}

// --- A command ------------------------------------------------------------------------------------

const sentence = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);

function ofCommand(
  did: CourseVisitData,
  command: CommandData,
  task: TaskData,
): Said {
  const { runs, results = [] } = command;
  const first = runs[0];
  const last = runs.at(-1);
  if (first === undefined || last === undefined) return {};
  const bad = failed(last);
  const over = between(first.startedAt, last.endedAt ?? last.startedAt);
  const facts = factsOf(
    ...results.map(({ name, value }) => ({
      // A command may name an output as another row is named: `runs`.
      id: `output ${name}`,
      label: stageName(name),
      value,
    })),
    runs.length > 1 && {
      label: "Runs",
      value: `${runs.length} over ${durationText(over)}`,
    },
  );
  const reopened = reopenedBy(did, task);
  if (bad)
    return {
      lead: last.reason?.trim() || sentence(runWords(last)),
      mark: "fail",
      facts,
    };
  if (reopened !== undefined)
    return {
      lead: `The gate ${reopened} was opened again`,
      mark: "fail",
      facts,
    };
  if (last.endedAt === undefined)
    return { lead: isPaused(task) ? "Paused" : "Running", facts };
  // Its results say what came of it, and the mark of its row that it succeeded.
  if (results.length > 0) return { facts };
  return { lead: "Succeeded", mark: "ok", facts };
}

// --- An agent's work ------------------------------------------------------------------------------

/** The commits of one visit. A stage's count of visits can start again, so its time counts too. */
const commitsOf = (task: TaskData, n: number, commits: readonly CommitData[]) =>
  commits.filter((commit) => {
    const visit = task.stageVisits[n - 1];
    const next = task.stageVisits[n];
    return (
      visit !== undefined &&
      commit.stage === visit.stage &&
      (commit.visit === undefined || commit.visit === visit.visit) &&
      (commit.at === undefined ||
        (Date.parse(commit.at) >= Date.parse(visit.startedAt) &&
          (next === undefined ||
            Date.parse(commit.at) <= Date.parse(next.startedAt))))
    );
  });

function filesFact(commits: readonly CommitData[]): BlockFact | undefined {
  const files = filesOf(commits);
  if (files.files.length === 0) return undefined;
  const sizes = commits.flatMap(({ size }) => size ?? []);
  return {
    label: "Files",
    value: (
      <>
        {countText(files)}
        {/* One that was not measured would make the sum less than it is. */}
        {sizes.length === commits.length && (
          <BlockSize
            added={sizes.reduce((sum, { added }) => sum + added, 0)}
            removed={sizes.reduce((sum, { removed }) => sum + removed, 0)}
          />
        )}
      </>
    ),
  };
}

/** What the worker says it did, or why its last attempt came to nothing. */
function workLead(visit: VisitData): Pick<Said, "lead" | "mark"> {
  const summary = firstWords(summaryOf(visit) ?? "");
  if (summary !== "") return { lead: summary };
  const last = visit.attempts?.at(-1);
  if (last?.outcome === undefined || last.outcome === "accepted") return {};
  const { words, code, detail } = attemptEnd(last);
  const activity = last.cut?.lastActivity;
  return {
    lead: [
      words,
      [code, detail].filter(Boolean).join(" "),
      activity && `last activity: ${activity}`,
    ]
      .filter(Boolean)
      .join(" · "),
    mark: "fail",
  };
}

function Work(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly visit: VisitData;
  readonly quote: ReactNode;
}) {
  const { task, n, visit, quote } = props;
  const { adapter, model, worker } = visit;
  const commits = commitsOf(task, n, useCommits(task) ?? []);
  const lookOf = useWorkerLooks(task.factory.id);
  return (
    <StageBlockRow
      name={visit.stage}
      to={pageOf(task, n)}
      {...workLead(visit)}
      quote={quote}
      facts={factsOf(filesFact(commits))}
      by={{
        model: model && <BlockModel adapter={adapter} model={model} />,
        worker: worker && <BlockWorker id={worker} look={lookOf(worker)} />,
        cost: costText(visit.cost),
      }}
    />
  );
}

/** What is shown under the row of a visit that was opened. */
export function Opened(props: {
  readonly task: TaskData;
  /** Its place among the task's visits, from 1. */
  readonly n: number;
  readonly now: string;
}) {
  const { task, n, now } = props;
  const did = useCourse(task).find((one) => one.n === n);
  const visit = task.stageVisits[n - 1];
  const { delivery, command, review } = did ?? {};
  const of = { name: visit?.stage ?? did?.stage ?? "", to: pageOf(task, n) };
  const quote = <RunningThought task={task} n={n} now={now} />;
  if (delivery !== undefined)
    return (
      <Delivered {...of} task={task} n={n} delivery={delivery} quote={quote} />
    );
  if (command !== undefined && did !== undefined)
    return <StageBlockRow {...of} {...ofCommand(did, command, task)} />;
  if (review !== undefined)
    return <StageBlockRow {...of} {...ofReview(review, visit)} quote={quote} />;
  const gate = onlyAnswerOf(task, n);
  if (gate !== undefined) return <AnswerRow task={task} gate={gate} />;
  // A step of the runtime of which the log says no more than its times has nothing to show.
  return visit?.worker === undefined ? null : (
    <Work task={task} n={n} visit={visit} quote={quote} />
  );
}

const NO_VISITS: readonly CourseVisitData[] = [];

/** What each visit did beyond its one line; the page has read it already. */
function useCourse(task: TaskData): readonly CourseVisitData[] {
  const { ask } = useServices();
  return (
    useQuery(courseQuery(ask, task.factory.id, task.id)).data?.visits ??
    NO_VISITS
  );
}

/** The visit a gate opened after: the last of its stage that had begun by then. */
function visitOfGate(task: TaskData, gate: AnsweredGateData) {
  const at = task.stageVisits.findLastIndex(
    ({ stage, startedAt }) =>
      stage === gate.stage &&
      Date.parse(startedAt) <= Date.parse(gate.openedAt),
  );
  return at < 0 ? undefined : at + 1;
}

/** The gate that was answered in a visit no worker had a part in; the last, where there are more. */
export const onlyAnswerOf = (task: TaskData, n: number) =>
  task.stageVisits[n - 1]?.worker === undefined
    ? (task.answeredGates ?? []).findLast(
        (gate) => visitOfGate(task, gate) === n,
      )
    : undefined;

/** The same under the row of a stage in which nothing else happened. */
const AnswerRow = (props: {
  readonly task: TaskData;
  readonly gate: AnsweredGateData;
}) => (
  <li className="ofs-block-row">
    <OpenedAnswer {...props} />
  </li>
);

/** What a person was asked at a gate, and what they said. */
export function OpenedAnswer(props: {
  readonly task: TaskData;
  readonly gate: AnsweredGateData;
}) {
  const { task, gate } = props;
  const { question = "", choice, text = "", actor, answerer } = gate;
  const n = visitOfGate(task, gate);
  const asked = askedWords(question, false).title;
  const who = actor?.name ?? answerer;
  const wrote = text.trim() !== "" && (
    <AgentText>
      <Markdown text={text} inCard />
    </AgentText>
  );
  return (
    <StageBlock
      name={gate.stage}
      to={n === undefined ? undefined : pageOf(task, n)}
      lead={asked === "" ? undefined : firstWords(asked)}
      facts={factsOf(
        // A gate that takes any words has no choice: what was written is the answer.
        choice === undefined
          ? wrote && { label: "Answer", value: wrote }
          : { label: "Answer", value: stageName(choice) },
        choice !== undefined && wrote && { label: "Note", value: wrote },
      )}
      by={{ person: who && <BlockPerson name={who} /> }}
    />
  );
}
