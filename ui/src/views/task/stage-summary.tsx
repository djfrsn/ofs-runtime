/**
 * One row per stage visit, above the timeline, in the order the task made them: the stage (a link
 * that scrolls the timeline to that visit) and its visit number (a second visit is rework), who
 * ran it or reviewed it, what its checks decided in the end, what its own turns cost and when.
 */
import type {
  StageVisitView,
  VisitCheckView,
} from "../../../../src/ui/web/api-types.ts";
import { costText, plural } from "../../format.ts";
import { CountBadge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import { Icon } from "../../kit/icons.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { eventHref } from "./event-row.tsx";
import { timeOfDay } from "./task-format.ts";
import { TimelineIcon } from "./task-icons.tsx";

function VisitCheck(props: { readonly check: VisitCheckView }) {
  const { check } = props;
  return (
    <li
      data-slot="visit-check"
      data-passed={check.passed ? "true" : "false"}
      className="flex flex-wrap items-center gap-x-xs text-sm"
    >
      {check.passed ? (
        <TimelineIcon name="check-ran" size={12} />
      ) : (
        <Icon name="error" size={12} />
      )}
      <span className="font-mono">{check.name}</span>
      <strong
        className={
          check.passed ? "font-semibold" : "font-semibold text-accent-ink"
        }
      >
        {check.passed ? "passed" : "failed"}
      </strong>
      {check.failedBefore ? (
        <span className="text-muted">
          after failing earlier in this visit ({plural(check.runs, "run")})
        </span>
      ) : null}
    </li>
  );
}

function VisitWho(props: { readonly visit: StageVisitView }) {
  const { visit } = props;
  const reviewer = visit.reviewer;
  if (reviewer !== undefined) {
    const independence =
      reviewer.independence === undefined ? "" : `: ${reviewer.independence}`;
    const escalated =
      reviewer.escalated === true ? ", escalated for high risk" : "";
    return (
      <span data-slot="visit-who">
        <span className="font-mono">{visit.worker ?? "?"}</span>
        <span className="text-muted"> reviewed by </span>
        <span className="font-mono">
          {reviewer.adapter} / {reviewer.model}
        </span>
        <span className="text-sm text-muted">
          {" "}
          · the review policy chose it{independence}
          {escalated}
        </span>
      </span>
    );
  }
  const on =
    visit.adapter !== undefined && visit.model !== undefined
      ? `${visit.adapter} / ${visit.model}`
      : (visit.model ?? visit.adapter);
  return (
    <span data-slot="visit-who">
      <span className="font-mono">{visit.worker ?? "?"}</span>
      <span className="text-muted"> on </span>
      {on === undefined ? (
        <span className="text-muted">an adapter the log does not name</span>
      ) : (
        <span className="font-mono">{on}</span>
      )}
    </span>
  );
}

function VisitRow(props: {
  readonly taskId: string;
  readonly visit: StageVisitView;
}) {
  const { visit } = props;
  const cost = costText(visit.cost);
  const rework = visit.visit > 1;
  const ended =
    visit.endedAt === undefined
      ? " · not ended"
      : `–${timeOfDay(visit.endedAt)}`;
  return (
    <li
      data-slot="visit-row"
      data-rework={rework ? "true" : undefined}
      className="frame-t border-line px-md py-xs first:border-t-0"
    >
      <div className="flex flex-wrap items-baseline gap-x-md gap-y-3xs">
        {visit.eventId === undefined ? (
          <span className="font-mono font-semibold">{visit.stage}</span>
        ) : (
          <a
            data-slot="visit-link"
            href={eventHref(props.taskId, visit.eventId)}
            className="font-mono font-semibold"
          >
            {visit.stage}
          </a>
        )}
        <span
          className={cx(
            "inline-flex items-center gap-3xs text-sm",
            rework ? "font-semibold text-accent-ink" : "text-muted",
          )}
        >
          visit {visit.visit}
          {rework ? (
            <>
              {" · "}
              <TimelineIcon name="kickback" size={11} /> rework
            </>
          ) : null}
        </span>
        <VisitWho visit={visit} />
        <span data-slot="cost">
          <span
            data-slot="cost-value"
            data-missing={visit.cost.usd === null ? "true" : undefined}
            className={
              visit.cost.usd === null ? "italic text-muted" : undefined
            }
          >
            {cost.main}
          </span>
          {cost.note === null ? null : (
            <span className="text-sm text-muted"> · {cost.note}</span>
          )}
        </span>
        <span className="whitespace-nowrap text-sm text-muted">
          {timeOfDay(visit.startedAt)}
          {ended}
        </span>
      </div>
      {visit.reviewSkipped === undefined ? null : (
        <p className="m-0 mt-3xs text-sm text-muted">
          No reviewer turn: {visit.reviewSkipped}
        </p>
      )}
      {visit.checks.length > 0 ? (
        <ul className="m-0 mt-3xs list-none p-0">
          {visit.checks.map((check) => (
            <VisitCheck key={check.name} check={check} />
          ))}
        </ul>
      ) : (
        <p className="m-0 mt-3xs text-sm text-muted">
          No check ran in this visit.
        </p>
      )}
    </li>
  );
}

export function StageSummary(props: {
  readonly taskId: string;
  readonly visits: readonly StageVisitView[];
}) {
  const { visits } = props;
  return (
    <section aria-labelledby="stage-summary-title" data-slot="stage-summary">
      <SectionTitle id="stage-summary-title">
        Stages
        <CountBadge count={visits.length} what="stage visits" />
        <span data-slot="count-what" className="text-sm font-normal text-muted">
          {plural(visits.length, "stage visit")}
        </span>
      </SectionTitle>
      {visits.length === 0 ? (
        <p className="m-0 text-muted">This task has entered no stage yet.</p>
      ) : (
        <>
          <ol
            aria-labelledby="stage-summary-title"
            className="m-0 list-none rounded-card frame border-line bg-surface p-0"
          >
            {visits.map((visit) => (
              <VisitRow
                key={`${visit.stage}:${visit.visit}:${visit.startedAt}`}
                taskId={props.taskId}
                visit={visit}
              />
            ))}
          </ol>
          <p className="m-0 mt-xs text-sm text-muted">
            Cost is the cost of the stage’s own turns; an edge choice, a gate
            decision and a judge are counted on the task, not on the stage.
          </p>
        </>
      )}
    </section>
  );
}
