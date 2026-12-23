/** A delivery among what happened: its row, each step it took, and the pull request it left. */
import {
  PullCard,
  PullCheckOff,
  PullChecks,
  PullOff,
  PullStack,
} from "../../kit/pull-card.tsx";
import {
  type BodyEnd,
  RuntimeRow,
  SentBack,
  StageAside,
  StageNote,
  StageStep,
  StageSteps,
  StepLine,
  StepOff,
} from "../../kit/stage-body.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { DeliveryData, SyncData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { durationText } from "./words.ts";

const short = (commit: string | undefined) => (commit ?? "").slice(0, 7);

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** A row of a stage list ends in more ways than a body's row has marks for. */
export const bodyEnd = (end: StageEnd | undefined): BodyEnd =>
  end === undefined || end === "held" || end === "idle" ? "stopped" : end;

/** A look at the target that did not let the delivery go on. */
const STOPPED = new Set(["conflict", "refused", "blocked", "failed"]);

/** The sync that stopped the delivery: its last, when nothing was pushed after it. */
export function stoppedAt(delivery: DeliveryData): SyncData | undefined {
  const last = delivery.syncs.at(-1);
  return last !== undefined &&
    STOPPED.has(last.outcome) &&
    delivery.pushed === undefined
    ? last
    : undefined;
}

/** What the delivery came to, after what its row said of the time it took. */
export function deliveryWords(delivery: DeliveryData, said: string): string {
  const { pullRequest, pushed } = delivery;
  if (delivery.failed !== undefined) return "Delivery failed";
  const stopped = stoppedAt(delivery);
  if (stopped !== undefined)
    return `Update from ${stopped.base ?? delivery.base ?? "the target"} · ${stopped.outcome}`;
  const did =
    pullRequest !== undefined
      ? `${pullRequest.action === "opened" ? "opened" : "updated"} PR #${pullRequest.number}`
      : pushed !== undefined
        ? "pushed"
        : undefined;
  return [said, did].filter((part) => part).join(" · ");
}

/** The first files of a conflict, and how many more there are. */
const FILES = 3;

function Sync(props: {
  readonly sync: SyncData;
  readonly delivery: DeliveryData;
}) {
  const { sync, delivery } = props;
  const base = sync.base ?? delivery.base ?? "the target";
  const branch = delivery.branch ?? "the task's branch";
  const took =
    sync.durationMs === undefined ? undefined : durationText(sync.durationMs);
  const at = sync.target !== undefined && (
    <>
      {" "}
      @ <code>{short(sync.target)}</code>
    </>
  );
  if (sync.outcome === "conflict") {
    const named = sync.conflicts.slice(0, FILES);
    const more = sync.conflictCount - named.length;
    return (
      <>
        <StageStep
          end="done"
          title={
            <>
              Fetch <code>{base}</code>
            </>
          }
        >
          <StepLine>
            <code>{base}</code> is now{at}
          </StepLine>
        </StageStep>
        <StageStep
          end="fail"
          title={
            <>
              Merge <code>{base}</code> into <code>{branch}</code>
            </>
          }
          took={took}
        >
          <StepLine>
            Conflict in {plural(sync.conflictCount, "file")}
            {named.length > 0 && ": "}
            {named.map((file, at) => (
              <span key={file}>
                {at > 0 && ", "}
                <code>{file}</code>
              </span>
            ))}
            {more > 0 && ` and ${more} more`}
          </StepLine>
        </StageStep>
      </>
    );
  }
  const good = sync.outcome === "current" || sync.outcome === "merged";
  return (
    <StageStep
      end={good ? "done" : "fail"}
      title={
        <>
          Update from <code>{base}</code>
          {!good && ` · ${sync.outcome}`}
        </>
      }
      took={took}
    >
      <StepLine>
        {sync.outcome === "current" && (
          <>
            Fetched <code>{base}</code>
            {at}: <code>{branch}</code> already holds it.
          </>
        )}
        {sync.outcome === "merged" && (
          <>
            Fetched <code>{base}</code>
            {at} and merged it into <code>{branch}</code>
            {sync.merged !== undefined && (
              <>
                {" "}
                as <code>{short(sync.merged)}</code>
              </>
            )}
            .
            {sync.overlapCount > 0 &&
              ` ${plural(sync.overlapCount, "file")} both sides changed merged cleanly.`}
          </>
        )}
        {!good && (sync.reason ?? "The log gives no reason.")}
      </StepLine>
    </StageStep>
  );
}

/** What the delivery published on the pull request, and what it did not. */
function artifactWords(delivery: DeliveryData): string | undefined {
  const published = delivery.artifacts.filter((one) => one.published);
  const skipped = delivery.artifacts.filter((one) => !one.published);
  const parts = [
    published.length > 0 &&
      `${plural(published.length, "artifact")} published: ${published.map(({ name }) => name).join(", ")}`,
    skipped.length > 0 &&
      `not published: ${skipped.map(({ name, reason }) => (reason ? `${name} (${reason})` : name)).join(", ")}`,
  ].filter((part) => part !== false);
  return parts.length === 0 ? undefined : parts.join(" · ");
}

/** `#129` of the address of a pull request; the address where it has no number. */
const numberOf = (url: string) => {
  const number = /\/(\d+)\/?$/.exec(url)?.[1];
  return number === undefined ? url : `#${number}`;
};

function Pull(props: { readonly delivery: DeliveryData }) {
  const { delivery } = props;
  const pull = delivery.pullRequest;
  if (pull === undefined) return null;
  const stack = delivery.stack ?? [];
  const under = stack[stack.indexOf(pull.url) - 1];
  const onGitHub = /^https:\/\/github\.com\//.test(pull.url);
  return (
    <PullCard
      number={pull.number}
      where={
        <>
          {delivery.repository !== undefined && `${delivery.repository} · `}
          <code>{pull.head}</code> → <code>{pull.base}</code>
        </>
      }
      state={
        pull.draft ? "Draft" : pull.action === "opened" ? "Opened" : "Updated"
      }
      tone={pull.draft ? "plain" : "ok"}
      url={pull.url}
      view={onGitHub ? "View on GitHub" : "View pull request"}
      stack={
        under !== undefined && (
          <PullStack
            on={numberOf(under)}
            text="the pull request under this one in its stack"
          />
        )
      }
    >
      <PullOff
        text="Show PR description"
        about={`the words of pull request ${pull.number}`}
      />
      <PullChecks
        title={`CI checks on #${pull.number}`}
        note="not read from the forge yet"
      >
        <PullCheckOff text="A row for each check of the pull request" />
      </PullChecks>
    </PullCard>
  );
}

export function DeliveryBody(props: {
  readonly visit: CoursePart;
  readonly delivery: DeliveryData;
  readonly task: TaskData;
}) {
  const { visit, delivery, task } = props;
  const { pushed, pullRequest, failed } = delivery;
  const stopped = stoppedAt(delivery);
  const seen = task.stageVisits[visit.n - 1];
  const next = task.stageVisits[visit.n];
  const published = artifactWords(delivery);
  // A look at the target that stopped the delivery is not its failure: the task goes on elsewhere.
  const end =
    failed !== undefined
      ? "fail"
      : stopped !== undefined
        ? "stopped"
        : bodyEnd(visit.row?.end);
  const steps =
    delivery.syncs.length > 0 ||
    pushed !== undefined ||
    pullRequest !== undefined ||
    failed !== undefined;
  return (
    <>
      <RuntimeRow
        name={visit.stage}
        tile={
          pushed === undefined && delivery.syncs.length > 0
            ? "update"
            : "deliver"
        }
        words={
          stopped !== undefined && failed === undefined ? (
            <>
              Update from{" "}
              <code>{stopped.base ?? delivery.base ?? "the target"}</code> ·{" "}
              {stopped.outcome}
            </>
          ) : (
            deliveryWords(delivery, visit.row?.words ?? "")
          )
        }
        end={end}
      />
      {steps && (
        <StageSteps label={`What ${visit.stage} did, visit ${visit.n}`}>
          {delivery.syncs.map((sync) => (
            <Sync key={sync.at} sync={sync} delivery={delivery} />
          ))}
          {pushed !== undefined && (
            <StageStep
              end="done"
              title={
                <>
                  Push <code>{pushed.branch}</code>
                </>
              }
            >
              <StepLine>
                Pushed to the task's own branch, now at{" "}
                <code>{short(pushed.commit)}</code>
              </StepLine>
            </StageStep>
          )}
          {pullRequest !== undefined && (
            <StageStep
              end="done"
              title={
                <>
                  {pullRequest.action === "opened" ? "Open" : "Update"} pull
                  request <b>#{pullRequest.number}</b>
                </>
              }
            >
              <StepLine>
                {pullRequest.draft ? "As a draft" : "Ready for review"}
                {(seen?.turns ?? 0) > 0 && seen?.worker !== undefined && (
                  <>
                    {" "}
                    · words by <code>{seen.worker}</code>
                  </>
                )}
                {published !== undefined && ` · ${published}`}
              </StepLine>
            </StageStep>
          )}
          {failed !== undefined && (
            <StageStep end="fail" title={`Delivery failed · ${failed.cause}`}>
              <StepLine>{failed.reason}</StepLine>
            </StageStep>
          )}
        </StageSteps>
      )}
      {stopped?.outcome === "conflict" && (
        <>
          <StageAside label="Conflicted with">
            <StepOff
              look="pill"
              text="The change it conflicted with"
              about="which change on the target the merge conflicted with"
            />
          </StageAside>
          {next !== undefined && (
            <SentBack
              title={
                <>
                  Sent back to{" "}
                  {next.worker !== undefined && (
                    <>
                      <code>{next.worker}</code> at{" "}
                    </>
                  )}
                  {next.stage}
                </>
              }
              text="With the files git could not merge named."
              files={stopped.conflicts}
              more={stopped.conflictCount - stopped.conflicts.length}
            />
          )}
        </>
      )}
      <Pull delivery={delivery} />
      {pullRequest !== undefined && (
        <StageNote icon="lock">
          The runtime pushes; agents can't. It pushes only to this task's own
          branch.
        </StageNote>
      )}
    </>
  );
}
