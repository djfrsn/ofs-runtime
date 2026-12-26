/**
 * The rows that any stage may have on the page of its visit, each closed until it is opened: the
 * files it changed, its checks, who reviewed it, the requests it made, its commits and its activity.
 * A part that has nothing to say is not there.
 */
import { useQuery } from "@tanstack/react-query";
import { RanOn } from "../../kit/agent-mark.tsx";
import { ChangeRows, LineCounts, RestRow } from "../../kit/commits.tsx";
import {
  AllowedLine,
  CardLink,
  CheckRun,
  CommitLine,
  DeniedCard,
  LoadedText,
  MiniFold,
  VisitCard,
  VisitFold,
  VisitMark,
  VisitWay,
} from "../../kit/visit-card.tsx";
import { StageName } from "../../kit/stage-name.tsx";
import { Markdown } from "../../markdown.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import {
  countAll,
  type Named,
  useActivityNamed,
  VisitActivity,
} from "./activity.tsx";
import { activityQuery } from "./activity-reads.ts";
import { type CommitData, filesOf } from "./changes-reads.ts";
import { useCommits } from "./changes.tsx";
import type { CourseVisitData, VisitDepthData } from "./depth-reads.ts";
import { TaskFile } from "./editor.tsx";
import { plural, shortCommit } from "./event-parts.ts";
import { clockText } from "./event-words.ts";
import { ChangedFile } from "./file-change.tsx";
import { fileChangeOf } from "./file-change-reads.ts";
import { taskPlaceAddress } from "./place.ts";
import type { TaskData } from "./reads.ts";
import type { VisitFilesData } from "./visit-data.ts";
import { useEventText } from "./visit-reads.ts";
import { durationText } from "./words.ts";

type Check = VisitDepthData["checks"][number];
type Reviewer = NonNullable<VisitDepthData["reviewedBy"]>;

const sum = (values: readonly (number | undefined)[]) =>
  values.reduce<number>((all, one) => all + (one ?? 0), 0);

/** A text of an event, asked for when it is drawn: that is when its row is opened. */
export function StoredText(props: {
  readonly task: string;
  readonly event: string;
  readonly path: string;
  readonly label: string;
}) {
  const { text, note } = useEventText(
    props.task,
    props.event,
    props.path,
    true,
  );
  return text?.trim() === "" ? (
    <LoadedText label={props.label} text={undefined} note="It wrote nothing." />
  ) : (
    <LoadedText label={props.label} text={text} note={note} />
  );
}

/** A file of the visit; without its lines where only the names are known. */
interface Row {
  readonly repository: string;
  readonly path: string;
  readonly added?: number;
  readonly removed?: number;
}

/** The files the visit changed; `files` is null where the server cannot say their lines. */
export function VisitFiles(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly files: VisitFilesData | null | undefined;
  readonly commits: VisitDepthData["commits"];
}) {
  const { task, n, files, commits } = props;
  if (files === undefined) return null;
  const asked = {
    read: `${fileChangeOf(task.id)}?visit=${n}`,
    at: commits.at(-1)?.commit ?? "",
  };
  // Without their lines, they are the files the commits name.
  const named = filesOf(commits);
  const rows: readonly Row[] = files?.files ?? named.files;
  if (rows.length === 0) return null;
  const count = files?.count ?? rows.length;
  const more = count - rows.length;
  return (
    <VisitCard
      title="Files"
      says={`${count.toLocaleString("en-US")}${files === null && named.more ? "+" : ""}`}
    >
      <ChangeRows>
        {rows.map((file) => (
          <ChangedFile
            key={`${file.repository} ${file.path}`}
            asked={{ ...asked, repository: file.repository, path: file.path }}
            name={<TaskFile task={task} file={file.path} parted />}
            lines={
              file.added === undefined || file.removed === undefined
                ? undefined
                : { added: file.added, removed: file.removed }
            }
            none="The stage's change as a whole has nothing in this file."
          />
        ))}
        {more > 0 && (
          <RestRow text={`and ${more.toLocaleString("en-US")} more`} />
        )}
        {files === null && named.more && (
          <RestRow text="and more that the commits do not list" />
        )}
      </ChangeRows>
    </VisitCard>
  );
}

/** How a check went over all its attempts, and how long they took together. */
function checkWords({ passed, runs }: Check): string {
  const took = durationText(sum(runs.map((run) => run.durationMs)));
  const failedBefore = runs.some((run) => !run.passed);
  if (!passed) return `Failed · ${took}`;
  return failedBefore
    ? `Passed on attempt ${runs.at(-1)?.attempt ?? runs.length} · ${took}`
    : took;
}

function runWords(run: Check["runs"][number]): string {
  if (run.passed) return "passed";
  if (run.timedOut) return "timed out";
  return run.exitCode === null ? "failed" : `failed · exit ${run.exitCode}`;
}

export function VisitChecks(props: {
  readonly task: TaskData;
  readonly checks: VisitDepthData["checks"];
}) {
  const { task, checks } = props;
  if (checks.length === 0) return null;
  const failed = checks.filter(({ passed }) => !passed).length;
  return (
    <VisitCard
      title="Checks"
      says={
        failed === 0
          ? `${checks.length} passed`
          : `${failed} of ${checks.length} failed`
      }
    >
      {checks.map((check) => (
        <VisitFold
          key={check.name}
          title={check.command === "" ? check.name : check.command}
          mono
          lead={
            <VisitMark
              good={check.passed}
              says={check.passed ? "Passed" : "Failed"}
            />
          }
          beside={checkWords(check)}
          fail={!check.passed}
        >
          {check.runs.map((run) => (
            <CheckRun
              key={run.event}
              label={`attempt ${run.attempt}`}
              passed={run.passed}
              words={runWords(run)}
              detail={
                run.durationMs === undefined
                  ? undefined
                  : durationText(run.durationMs)
              }
            >
              <StoredText
                task={task.id}
                event={run.event}
                path="payload.output"
                label={`Output of ${check.name}, attempt ${run.attempt}`}
              />
            </CheckRun>
          ))}
        </VisitFold>
      ))}
    </VisitCard>
  );
}

const VERDICT = {
  approved: "Approved",
  changes_requested: "Changes requested",
} as const;

/** Who reviewed the work of the visit: the way to that review. */
export function ReviewedAt(props: {
  readonly task: TaskData;
  readonly by: Reviewer | undefined;
  readonly course: readonly CourseVisitData[];
}) {
  const { task, by, course } = props;
  if (by === undefined) return null;
  const verdict = course.find(({ n }) => n === by.n)?.review?.verdict;
  const skipped = by.skipped !== undefined;
  return (
    <VisitCard label="Reviewed at">
      <VisitWay
        icon="eye"
        to={taskPlaceAddress(task.factory.id, task.id, { stage: by.n })}
        end={verdict && VERDICT[verdict]}
      >
        {skipped ? "Review skipped at " : "Reviewed at "}
        <StageName id={by.stage} />
        {!skipped && by.adapter !== undefined && (
          <>
            {" by "}
            {by.model === undefined ? (
              <code>{by.adapter}</code>
            ) : (
              <RanOn adapter={by.adapter} model={by.model} />
            )}
          </>
        )}
      </VisitWay>
    </VisitCard>
  );
}

const whatOf = (one: VisitDepthData["permissions"][number]) =>
  [one.tool === "" ? one.toolKind : one.tool, one.command]
    .filter((part) => part !== undefined && part !== "")
    .join(": ");

function Permissions(props: {
  readonly factory: string;
  readonly depth: VisitDepthData;
}) {
  const { allowed, denied, permissions } = props.depth;
  if (allowed + denied === 0) return null;
  const shownAllowed = permissions.filter(
    ({ decision }) => decision === "allowed",
  );
  return (
    <VisitFold
      title="Permissions"
      count={allowed + denied}
      beside={
        denied > 0 ? `${denied.toLocaleString("en-US")} denied` : "All allowed"
      }
    >
      {permissions
        .filter(({ decision }) => decision === "denied")
        .map((one) => (
          <DeniedCard
            key={one.event}
            what={whatOf(one)}
            command={one.command}
            at={clockText(one.at)}
            note={one.reason}
          />
        ))}
      {allowed > 0 && (
        <MiniFold title={plural(allowed, "allowed request")}>
          {shownAllowed.map((one) => (
            <AllowedLine
              key={one.event}
              what={whatOf(one)}
              command={one.command}
              at={clockText(one.at)}
            />
          ))}
          {allowed > shownAllowed.length && (
            <span>
              {shownAllowed.length === 0
                ? "They are listed in the activity, under Tool calls."
                : `${(allowed - shownAllowed.length).toLocaleString("en-US")} more are listed in the activity, under Tool calls.`}
            </span>
          )}
        </MiniFold>
      )}
      <CardLink
        text="Permission rules for this factory"
        to={pageAddress(props.factory, "blueprint")}
      />
    </VisitFold>
  );
}

type Size = NonNullable<CommitData["size"]>;

/** The lines of all of them; none where one of them has no size in the log. */
function linesOf(sizes: readonly (Size | null | undefined)[]) {
  const known = sizes.filter((size) => size != null);
  return known.length < sizes.length
    ? undefined
    : {
        added: sum(known.map(({ added }) => added)),
        removed: sum(known.map(({ removed }) => removed)),
      };
}

function Commits(props: {
  readonly task: TaskData;
  readonly commits: VisitDepthData["commits"];
}) {
  const { task, commits } = props;
  // The visit has its commits by their ids; their titles and sizes are with those of the task.
  const all = useCommits(task);
  if (commits.length === 0) return null;
  const known = new Map(all?.map((one) => [one.commit, one]));
  const lines = linesOf(commits.map(({ commit }) => known.get(commit)?.size));
  return (
    <VisitFold
      title="Commits"
      count={commits.length}
      beside={lines && <LineCounts {...lines} />}
      close
    >
      {commits.map(({ commit, repository, paths, pathCount, event }) => {
        const { title, size } = known.get(commit) ?? {};
        return (
          <CommitLine
            key={event}
            commit={shortCommit(commit)}
            text={title ?? `${repository} · ${paths.join(", ")}`}
            beside={
              size == null ? (
                plural(pathCount, "file")
              ) : (
                <LineCounts {...size} />
              )
            }
          />
        );
      })}
    </VisitFold>
  );
}

/** The runtime's log of the visit, with its filters. It is open where the address names a row of it. */
function ActivityFold(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly stage: string;
  readonly named: Named | undefined;
  readonly live: boolean;
  readonly now: string;
}) {
  const { task, n, stage, named, live, now } = props;
  const { ask } = useServices();
  const factory = task.factory.id;
  const read = useQuery(
    activityQuery(ask, { factory, task: task.id }, { of: n, kinds: [] }, false),
  );
  const counts = read.data?.activity?.counts;
  return (
    <VisitFold
      title="Activity"
      open={useActivityNamed(named)}
      beside={
        counts &&
        plural(countAll(counts, false), "event") + (live ? " so far" : "")
      }
    >
      <VisitActivity
        factory={factory}
        task={task}
        n={n}
        stage={stage}
        named={named}
        now={now}
        inRow
      />
    </VisitFold>
  );
}

/** What is there to look at behind the rest: the requests, the commits, the log. */
export const VisitMore = (
  props: Parameters<typeof ActivityFold>[0] & {
    /** Null where the server does not give it: the log is there then too. */
    readonly depth: VisitDepthData | null;
  },
) => (
  <VisitCard label="More of this visit">
    {props.depth !== null && (
      <>
        <Permissions factory={props.task.factory.id} depth={props.depth} />
        <Commits task={props.task} commits={props.depth.commits} />
      </>
    )}
    <ActivityFold {...props} />
  </VisitCard>
);

/** A text an agent wrote, in an opened row. */
export const Written = (props: {
  readonly label: string;
  readonly text: string;
}) => (
  <LoadedText
    label={props.label}
    text={props.text}
    written={<Markdown text={props.text} inCard />}
  />
);
