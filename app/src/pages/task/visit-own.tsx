/**
 * What only a review, a delivery and a command have on the page of a visit, by what the task
 * recorded. What an agent or a gate left to be read: `visit-left.tsx`. Every row that opens is
 * closed at first.
 */
import { useQuery } from "@tanstack/react-query";
import { ModelName, RanOn } from "../../kit/agent-mark.tsx";
import { AgentText } from "../../kit/agent-text.tsx";
import { ChangeRows, RestRow } from "../../kit/commits.tsx";
import {
  CheckRun,
  VisitCard,
  VisitFact,
  VisitFold,
  VisitMark,
  VisitNote,
  VisitWay,
} from "../../kit/visit-card.tsx";
import { Markdown } from "../../markdown.tsx";
import { useServices } from "../../shell/services.ts";
import { TaskFile } from "./editor.tsx";
import { firstLine } from "./criteria-view.ts";
import {
  type CommandData,
  type CourseVisitData,
  type DeliveryData,
  type ReviewData,
} from "./depth-reads.ts";
import { list, obj, plural, shortCommit, str } from "./event-parts.ts";
import { evidenceQuery } from "./evidence-reads.ts";
import { Listed, tallyOf } from "./pull-live.tsx";
import { useLivePull } from "./pull-reads.ts";
import { useNow, useOld, useShownPull } from "./pull-shown.ts";
import { reasonWords } from "./pull-words.ts";
import { taskPlaceAddress } from "./place.ts";
import type { TaskData } from "./reads.ts";
import { useVisitEvents } from "./visit-data.ts";
import { StoredText, Written } from "./visit-parts.tsx";
import { durationText } from "./words.ts";

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

/** How far the reviewer is from who wrote the change; a kind this page does not know is left out. */
const APART = new Map([
  ["different-family", "Another company's model than the author's"],
  ["different-model", "Another model than the author's"],
  ["same-model-new-session", "The author's own model, in a new session"],
]);

/** Why it was this one, of several that could have reviewed. */
const WHY = new Map([
  ["own", "It reviewed this task before"],
  ["turn", "It was its turn: its last review is the longest ago"],
  ["most-independent", "It is the most independent of the author"],
]);

function Criteria(props: {
  readonly task: TaskData;
  readonly criteria: ReviewData["criteria"];
}) {
  const { task, criteria } = props;
  const { ask } = useServices();
  const { data } = useQuery(evidenceQuery(ask, task.factory.id, task.id));
  if (criteria.length === 0) return null;
  const texts = new Map(data?.criteria.map(({ id, text }) => [id, text]));
  const met = criteria.filter((one) => one.met).length;
  return (
    <VisitCard title="Criteria" says={`${met} of ${criteria.length} met`}>
      {criteria.map(({ id, met: good, evidence }) => {
        const text = texts.get(id);
        const mark = <VisitMark good={good} says={good ? "Met" : "Not met"} />;
        const title = text === undefined ? id : firstLine(text);
        if (evidence.trim() === "" && title === (text ?? id))
          return (
            <VisitFact key={id} label={title} mark={mark}>
              {text === undefined ? "" : id}
            </VisitFact>
          );
        return (
          <VisitFold
            key={id}
            title={title}
            lead={mark}
            beside={text === undefined ? undefined : id}
          >
            {text !== undefined && title !== text.trim() && (
              <AgentText>
                <Markdown text={text} inCard />
              </AgentText>
            )}
            {evidence.trim() !== "" && (
              <Written label={`What was found of ${id}`} text={evidence} />
            )}
          </VisitFold>
        );
      })}
    </VisitCard>
  );
}

/** Who else could have reviewed, as the log has them, without the one that did. */
function othersOf(payload: ReturnType<typeof obj>) {
  return list(payload["candidates"]).flatMap((one) => {
    const { adapter, model, independence, limit } = obj(one);
    const by = { adapter: str(adapter), model: str(model) };
    if (by.adapter === undefined || by.model === undefined) return [];
    if (
      by.adapter === str(payload["adapter"]) &&
      by.model === str(payload["model"])
    )
      return [];
    const what = str(obj(limit)["what"]);
    return [
      {
        adapter: by.adapter,
        model: by.model,
        says: [
          APART.get(str(independence) ?? ""),
          what === undefined ? undefined : `at its ${what}`,
        ]
          .filter((part) => part !== undefined)
          .join(" · "),
      },
    ];
  });
}

function Reviewer(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly review: ReviewData;
}) {
  const { task, n, review } = props;
  const events = useVisitEvents(task, n, "other", true);
  const { reviewer } = review;
  if (reviewer === undefined) return null;
  // Another one takes over from a reviewer at its limit: the last is who reviewed.
  const assigned = obj(
    events.findLast(({ type }) => type === "review.assigned")?.payload,
  );
  const others = othersOf(assigned);
  const apart = APART.get(reviewer.independence ?? "");
  const why = WHY.get(str(assigned["why"]) ?? "");
  const more = [
    why,
    apart,
    reviewer.escalated === true
      ? "The stronger model, for the risk"
      : undefined,
    reviewer.role === undefined
      ? undefined
      : `The worker's role: ${reviewer.role}`,
    review.tier === undefined ? undefined : `Risk tier: ${review.tier}`,
    ...review.tierReasons,
  ].filter((line) => line !== undefined);
  return (
    <VisitCard
      title="Reviewer"
      says={<RanOn adapter={reviewer.adapter} model={reviewer.model} />}
    >
      {more.length > 0 && (
        <VisitFold title="Why it was chosen" beside={apart ?? why} close>
          {more.map((line) => (
            <VisitNote key={line} text={line} />
          ))}
        </VisitFold>
      )}
      {others.length > 0 && (
        <VisitFold
          title="Other candidates"
          count={others.length}
          beside={others.map(({ adapter, model }, at) => (
            <span key={`${adapter} ${model}`}>
              <ModelName id={model} />
              {at < others.length - 1 && ","}
            </span>
          ))}
        >
          {others.map(({ adapter, model, says }) => (
            <VisitFact
              key={`${adapter} ${model}`}
              label={<RanOn adapter={adapter} model={model} />}
            >
              {says}
            </VisitFact>
          ))}
        </VisitFold>
      )}
    </VisitCard>
  );
}

export const ReviewOwn = (props: {
  readonly task: TaskData;
  readonly n: number;
  readonly review: ReviewData;
}) => (
  <>
    <Criteria task={props.task} criteria={props.review.criteria} />
    <Reviewer {...props} />
  </>
);

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

type PullRequest = NonNullable<DeliveryData["pullRequest"]>;

/** How the target was looked at, one line a time, and where the branch stands. */
function Branch({ delivery }: { readonly delivery: DeliveryData }) {
  const { branch, pushed, pullRequest: pull } = delivery;
  const name = branch ?? pushed?.branch ?? pull?.head;
  if (name === undefined) return null;
  const base = delivery.base ?? pull?.base;
  return (
    <VisitFold
      title="Branch"
      beside={
        <code>
          {name}
          {base !== undefined && ` → ${base}`}
        </code>
      }
      close
    >
      {delivery.repository !== undefined && (
        <VisitNote text={`In ${delivery.repository}`} />
      )}
      {delivery.syncs.map(({ at, outcome, base: from, reason }) => (
        <VisitNote
          key={at}
          text={[
            `Update from ${from ?? base ?? "the target"}: ${outcome}`,
            reason,
          ]
            .filter((part) => part !== undefined)
            .join(" · ")}
        />
      ))}
      <VisitNote
        text={
          pushed === undefined
            ? "Not pushed"
            : `Pushed at ${shortCommit(pushed.commit)}`
        }
      />
    </VisitFold>
  );
}

/** The files git could not merge, for each look at the target that ended in a conflict. */
const Conflicts = (props: {
  readonly task: TaskData;
  readonly delivery: DeliveryData;
}) =>
  props.delivery.syncs
    .filter(({ outcome }) => outcome === "conflict")
    .map(({ at, base, conflicts, conflictCount }) => {
      const more = conflictCount - conflicts.length;
      return (
        <VisitFold
          key={at}
          title={`Conflict with ${base ?? props.delivery.base ?? "the target"}`}
          beside={plural(conflictCount, "file")}
          fail
        >
          <ChangeRows>
            {conflicts.map((file) => (
              <li key={file} className="ofs-commits-row">
                <TaskFile task={props.task} file={file} parted />
              </li>
            ))}
            {more > 0 && (
              <RestRow text={`and ${more.toLocaleString("en-US")} more`} />
            )}
          </ChangeRows>
        </VisitFold>
      );
    });

/** What the forge has of the pull request: its checks, and its description. */
function Pull(props: { readonly task: TaskData; readonly pull: PullRequest }) {
  const live = useLivePull(props.task, props.pull.url);
  const shown = useShownPull(live, props.pull);
  const old = useOld(live);
  const now = useNow(live);
  const reading = live.pull?.reading;
  if (reading === undefined)
    return (
      <VisitFact label="CI checks">
        {live.problem === undefined
          ? "Reading them from the forge"
          : `Not read: ${reasonWords(live.problem)}`}
      </VisitFact>
    );
  const stale = live.problem !== undefined || old !== undefined;
  const age = live.problem === undefined ? old : "not up to date";
  return (
    <>
      {reading.checks.length === 0 ? (
        <VisitFact label="CI checks">{tallyOf(reading, shown)}</VisitFact>
      ) : (
        <VisitFold
          title="CI checks"
          beside={
            <>
              {tallyOf(reading, shown)}
              {age !== undefined && <span>{age}</span>}
            </>
          }
        >
          <Listed
            reading={reading}
            at={stale ? Date.parse(reading.readAt) : now}
            stale={stale}
          />
        </VisitFold>
      )}
      {reading.body.trim() !== "" && (
        <VisitFold title="Description">
          <AgentText>
            <Markdown ofPull text={reading.body} />
          </AgentText>
        </VisitFold>
      )}
    </>
  );
}

export function DeliveryOwn(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly delivery: DeliveryData;
  readonly course: readonly CourseVisitData[];
}) {
  const { task, n, delivery, course } = props;
  const pull = delivery.pullRequest;
  // What the forge says now is of the last delivery, not of one before it.
  const last = course.findLast(
    (one) => one.delivery?.pullRequest?.url === pull?.url,
  )?.n;
  const later = last === undefined || last === n ? undefined : last;
  const conflicted = delivery.syncs.some(
    ({ outcome }) => outcome === "conflict",
  );
  if (pull === undefined && delivery.branch === undefined && !conflicted)
    return null;
  return (
    <VisitCard label="Delivery">
      <Branch delivery={delivery} />
      <Conflicts task={task} delivery={delivery} />
      {pull !== undefined && later === undefined && (
        <Pull task={task} pull={pull} />
      )}
      {pull !== undefined && later !== undefined && (
        <VisitWay
          icon="commit"
          to={taskPlaceAddress(task.factory.id, task.id, { stage: later })}
          end="At the last delivery"
        >
          CI checks and description
        </VisitWay>
      )}
    </VisitCard>
  );
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

type Started = CommandData["runs"][number];

export const isGood = ({ result, exitCode }: Started) =>
  result === undefined ? exitCode === 0 : result === "success";

/** How the command ended, by its exit code, and how long it took. */
export function exitWords(run: Started): string {
  const code =
    run.endedAt === undefined
      ? "running"
      : run.timedOut === true
        ? "timed out"
        : run.exitCode == null
          ? "no exit code"
          : `exit ${run.exitCode}`;
  return run.durationMs === undefined
    ? code
    : `${code} · ${durationText(run.durationMs)}`;
}

export function CommandOwn(props: {
  readonly task: TaskData;
  readonly command: CommandData;
}) {
  const { task, command } = props;
  const last = command.runs.at(-1);
  const written = command.runs.filter(({ event }) => event !== undefined);
  return (
    <VisitCard label="Command">
      <VisitFact
        label={<code>{command.command}</code>}
        mark={
          last?.endedAt !== undefined && (
            <VisitMark
              good={isGood(last)}
              says={isGood(last) ? "Succeeded" : "Failed"}
            />
          )
        }
      >
        {last && exitWords(last)}
      </VisitFact>
      {written.length > 0 && (
        <VisitFold title="Output">
          {written.map((run, at) => (
            <CheckRun
              key={run.event}
              label={`attempt ${at + 1}`}
              passed={isGood(run)}
              words={exitWords(run)}
            >
              <StoredText
                task={task.id}
                event={run.event ?? ""}
                path="payload.output"
                label={`Output, attempt ${at + 1}`}
              />
            </CheckRun>
          ))}
        </VisitFold>
      )}
    </VisitCard>
  );
}
