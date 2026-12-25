/** A delivery among what happened: its row, each step it took, and the pull request it left. */
import { PullCard, PullStack } from "../../kit/pull-card.tsx";
import {
  type BodyEnd,
  RuntimeRow,
  SentBack,
  StageAside,
  StageStep,
  StageSteps,
  StepLine,
  StepOff,
} from "../../kit/stage-body.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { DeliveryData, SyncData } from "./depth-reads.ts";
import { PullLive, useIsLatest } from "./pull-live.tsx";
import { useLivePull } from "./pull-reads.ts";
import { pullWord } from "./pull-words.ts";
import type { TaskData } from "./reads.ts";
import { durationText } from "./words.ts";
import { StageName } from "../../kit/stage-name.tsx";
import { stageName } from "../../kit/stage-words.ts";

const short = (commit: string | undefined) => (commit ?? "").slice(0, 7);

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** A row of a stage list ends in more ways than a body's row has marks for. */
export const bodyEnd = (end: StageEnd | undefined): BodyEnd =>
  end === undefined || end === "held" || end === "idle" ? "stopped" : end;

/** A look at the target that did not let the delivery go on. */
const STOPPED = new Set(["conflict", "refused", "blocked", "failed"]);

/** The sync that stopped the delivery: its last, when nothing was pushed after it. */
function stoppedAt(delivery: DeliveryData): SyncData | undefined {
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

interface SyncProps {
  readonly sync: SyncData;
  readonly delivery: DeliveryData;
}

/** The names a look at the target is said with, and how long it took. */
const syncNames = ({ sync, delivery }: SyncProps) => ({
  base: sync.base ?? delivery.base ?? "the target",
  branch: delivery.branch ?? "the task's branch",
  took:
    sync.durationMs === undefined ? undefined : durationText(sync.durationMs),
});

/** The commit the target was at, where the log has it. */
const Target = ({ sync }: { readonly sync: SyncData }) =>
  sync.target !== undefined && (
    <>
      {" "}
      @ <code>{short(sync.target)}</code>
    </>
  );

/** A merge that git could not make: what was fetched, and the files it stopped at. */
function Conflict(props: SyncProps) {
  const { sync } = props;
  const { base, branch, took } = syncNames(props);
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
          <code>{base}</code> is now
          <Target sync={sync} />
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
          {named.map((file, place) => (
            <span key={file}>
              {place > 0 && ", "}
              <code>{file}</code>
            </span>
          ))}
          {more > 0 && ` and ${more} more`}
        </StepLine>
      </StageStep>
    </>
  );
}

/** What a look that went well says: the target was held already, or was merged. */
function Merged(props: SyncProps) {
  const { sync } = props;
  const { base, branch } = syncNames(props);
  if (sync.outcome === "current")
    return (
      <>
        Fetched <code>{base}</code>
        <Target sync={sync} />: <code>{branch}</code> already holds it.
      </>
    );
  return (
    <>
      Fetched <code>{base}</code>
      <Target sync={sync} /> and merged it into <code>{branch}</code>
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
  );
}

function Sync(props: SyncProps) {
  const { sync } = props;
  if (sync.outcome === "conflict") return <Conflict {...props} />;
  const { base, took } = syncNames(props);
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
        {good ? (
          <Merged {...props} />
        ) : (
          (sync.reason ?? "The log gives no reason.")
        )}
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

type PullRequest = NonNullable<DeliveryData["pullRequest"]>;

/** What the delivery did to it, as the log has it: said until the forge was read. */
const didTo = (pull: PullRequest) =>
  pull.draft ? "Draft" : pull.action === "opened" ? "Opened" : "Updated";

const toneOf = (word: string) =>
  word === "Merged" || word === "Landed"
    ? "merge"
    : word === "Draft" || word === "Closed"
      ? "plain"
      : "ok";

function Pull(props: {
  readonly n: number;
  readonly delivery: DeliveryData;
  readonly pull: PullRequest;
  readonly task: TaskData;
}) {
  const { n, delivery, pull, task } = props;
  const live = useLivePull(task, pull.url);
  // A delivery that a later one came after is what it was then: how the pull request stands now
  // is in the card of the last.
  const latest = useIsLatest(task, pull.url, n);
  const stack = delivery.stack ?? [];
  const under = stack[stack.indexOf(pull.url) - 1];
  const onGitHub = pull.url.startsWith("https://github.com/");
  const state = (latest ? pullWord(live) : undefined) ?? didTo(pull);
  return (
    <PullCard
      number={pull.number}
      title={live.pull?.reading?.title}
      where={
        <>
          {delivery.repository !== undefined && `${delivery.repository} · `}
          <code>{pull.head}</code> → <code>{pull.base}</code>
        </>
      }
      state={state}
      tone={toneOf(state)}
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
      {latest && <PullLive live={live} number={pull.number} />}
    </PullCard>
  );
}

interface BodyProps {
  readonly visit: CoursePart;
  readonly delivery: DeliveryData;
  readonly task: TaskData;
}

/** The delivery's own row: a look at the target that stopped it is not its failure. */
function Row({ visit, delivery }: BodyProps) {
  const stopped = stoppedAt(delivery);
  const failed = delivery.failed !== undefined;
  const halted = stopped !== undefined && !failed;
  const updating = delivery.pushed === undefined && delivery.syncs.length > 0;
  return (
    <RuntimeRow
      name={visit.stage}
      tile={updating ? "update" : "deliver"}
      words={
        halted ? (
          <>
            Update from{" "}
            <code>{stopped.base ?? delivery.base ?? "the target"}</code> ·{" "}
            {stopped.outcome}
          </>
        ) : (
          deliveryWords(delivery, visit.row?.words ?? "")
        )
      }
      end={failed ? "fail" : halted ? "stopped" : bodyEnd(visit.row?.end)}
    />
  );
}

/** The step of the pull request: how it was opened, whose words it has, what was published. */
function PullStep({ visit, delivery, task }: BodyProps) {
  const { pullRequest } = delivery;
  if (pullRequest === undefined) return null;
  const seen = task.stageVisits[visit.n - 1];
  const published = artifactWords(delivery);
  const wrote = (seen?.turns ?? 0) > 0 ? seen?.worker : undefined;
  return (
    <StageStep
      end="done"
      title={
        <>
          {pullRequest.action === "opened" ? "Open" : "Update"} pull request{" "}
          <b>#{pullRequest.number}</b>
        </>
      }
    >
      <StepLine>
        {pullRequest.draft ? "As a draft" : "Ready for review"}
        {wrote !== undefined && (
          <>
            {" "}
            · by <code>{wrote}</code>
          </>
        )}
        {published !== undefined && ` · ${published}`}
      </StepLine>
    </StageStep>
  );
}

function Steps(props: BodyProps) {
  const { visit, delivery } = props;
  const { pushed, pullRequest, failed } = delivery;
  const any =
    delivery.syncs.length > 0 ||
    pushed !== undefined ||
    pullRequest !== undefined ||
    failed !== undefined;
  if (!any) return null;
  return (
    <StageSteps label={`What ${stageName(visit.stage)} did, visit ${visit.n}`}>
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
      <PullStep {...props} />
      {failed !== undefined && (
        <StageStep end="fail" title={`Delivery failed · ${failed.cause}`}>
          <StepLine>{failed.reason}</StepLine>
        </StageStep>
      )}
    </StageSteps>
  );
}

/** After a conflict: what it was with, and where the task was sent. */
function Conflicted({ visit, delivery, task }: BodyProps) {
  const stopped = stoppedAt(delivery);
  if (stopped?.outcome !== "conflict") return null;
  const next = task.stageVisits[visit.n];
  return (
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
              <StageName plain id={next.stage} />
            </>
          }
          text="With the files git could not merge named."
          files={stopped.conflicts}
          more={stopped.conflictCount - stopped.conflicts.length}
        />
      )}
    </>
  );
}

export function DeliveryBody(props: BodyProps) {
  const { visit, delivery, task } = props;
  const pull = delivery.pullRequest;
  return (
    <>
      <Row {...props} />
      <Steps {...props} />
      <Conflicted {...props} />
      {pull !== undefined && (
        <Pull n={visit.n} delivery={delivery} pull={pull} task={task} />
      )}
    </>
  );
}
