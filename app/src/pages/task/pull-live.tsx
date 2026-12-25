/**
 * The pull request of a delivery as the forge has it now: its card with its title, its state, its
 * description and each check, and the same in a line beside the task. It says how old what it shows
 * is and which commit that is of, and it claims nothing that was not read.
 */
import { useQuery } from "@tanstack/react-query";
import { AgentText } from "../../kit/agent-text.tsx";
import {
  ArtifactList,
  ArtifactsHead,
  DocumentEntry,
  LeftOutEntry,
  PullEntry,
} from "../../kit/artifacts.tsx";
import {
  PullCheckRows,
  PullChecks,
  PullFold,
  PullNote,
  PullWords,
} from "../../kit/pull-checks.tsx";
import { FactNote } from "../../kit/record.tsx";
import { Markdown } from "../../markdown.tsx";
import { useClock } from "../../shell/clock.ts";
import { useServices } from "../../shell/services.ts";
import { ChangeWays, useCommits } from "./changes.tsx";
import { courseQuery } from "./depth-reads.ts";
import { MadeEntries, madeCount, Screenshots, useMade } from "./made.tsx";
import {
  type CheckData,
  type LivePull,
  type ReadingData,
  useLivePull,
} from "./pull-reads.ts";
import {
  agoWords,
  CHECK_STATE,
  checkDetail,
  checksWords,
  checkTime,
  factWords,
  pullWord,
  reasonWords,
  shortCommit,
  tallyWords,
} from "./pull-words.ts";
import { taskPlaceAddress, useTaskPlace } from "./place.ts";
import type { TaskData } from "./reads.ts";
import { documentWords } from "./words.ts";

/** The most rows before those that passed are folded; what did not pass is never folded. */
const MOST_ROWS = 15;

const Commit = (props: { readonly of: string }) => (
  <code>{shortCommit(props.of)}</code>
);

/** Rows, each with its time at `at`; `stale` ones show nothing as under way. */
function Rows(props: {
  readonly label: string;
  readonly checks: readonly CheckData[];
  readonly at: number;
  readonly stale: boolean;
}) {
  const seen = new Map<string, number>();
  const checks = props.checks.map((check) => {
    // Two workflows may each have a job of one name: the second is told from the first.
    const before = seen.get(check.name) ?? 0;
    seen.set(check.name, before + 1);
    const { word, look } = CHECK_STATE[check.state];
    return {
      id: `${check.name} ${before}`,
      name: check.name,
      state: word,
      look: props.stale && look === "live" ? "wait" : look,
      detail: checkDetail(check),
      time: checkTime(check, props.at),
      url: check.url,
    };
  });
  return <PullCheckRows label={props.label} checks={checks} />;
}

/** The rows a person looks at, and under them what is folded into a count. */
function Listed(props: {
  readonly reading: ReadingData;
  readonly at: number;
  readonly stale: boolean;
}) {
  const { checks } = props.reading;
  const skipped = checks.filter(({ state }) => state === "skipped");
  const counted = checks.filter(({ state }) => state !== "skipped");
  const open = counted.filter(({ state }) => state !== "passed").length;
  const passed = counted.filter(({ state }) => state === "passed");
  const folded = passed.slice(Math.max(0, MOST_ROWS - open));
  return (
    <>
      {counted.length > 0 && (
        <Rows
          label="Checks"
          checks={counted.filter((check) => !folded.includes(check))}
          at={props.at}
          stale={props.stale}
        />
      )}
      {folded.length > 0 && (
        <PullFold text={`${folded.length} more passed`}>
          <Rows
            label="More that passed"
            checks={folded}
            at={props.at}
            stale={props.stale}
          />
        </PullFold>
      )}
      {skipped.length > 0 && (
        <PullFold text={`${skipped.length} skipped`}>
          <Rows
            label="Skipped"
            checks={skipped}
            at={props.at}
            stale={props.stale}
          />
        </PullFold>
      )}
    </>
  );
}

/** Which commit the checks are of, where it is not the one the task pushed last. */
function OtherCommit({ reading }: { readonly reading: ReadingData }) {
  const { standing, commit, pushed } = reading;
  if (standing === "current" || pushed === undefined) return null;
  return standing === "behind" ? (
    <PullNote tone="plain">
      The branch is at <Commit of={pushed} /> now, and the forge still answers
      for <Commit of={commit} />. The checks of the older commit are not shown
      for the newer one.
    </PullNote>
  ) : (
    <PullNote tone="plain">
      These checks are of <Commit of={commit} />, which this task did not push.
      The last it pushed is <Commit of={pushed} />.
    </PullNote>
  );
}

/**
 * That the change landed, where the forge's own word for it is another or was not read. Who pushed
 * it the log does not say: only a pull request the forge calls closed was landed past the forge.
 */
function Landed({ live }: { readonly live: LivePull }) {
  if (pullWord(live) !== "Landed") return null;
  const commit = live.pull?.landed?.commit;
  const unread = live.pull?.reading === undefined;
  return (
    <PullNote tone="plain">
      {unread
        ? "The task's log says that this change landed"
        : "The runtime landed this change with its own push"}
      {commit !== undefined && (
        <>
          , as <Commit of={commit} />
        </>
      )}
      {unread ? "." : ". The forge calls the pull request closed, not merged."}
    </PullNote>
  );
}

/**
 * The server's time now, in whole seconds since it answered and read again each second. A card that
 * is opened long after the answer came says how old it is, not how long the card is open.
 */
function useNow({ answered }: LivePull): number {
  const beat = useClock("");
  if (answered === undefined) return beat;
  const since = Math.max(0, Date.now() - answered.here);
  return answered.now + since - (since % 1000);
}

/** The longest a reading is shown while a page goes on asking, with a check under way and without. */
const OLD_GOING_MS = 25_000;
const OLD_MS = 75_000;

const GOING: ReadonlySet<CheckData["state"]> = new Set([
  "running",
  "queued",
  "expected",
]);

/** `read 5m ago` of a reading that may no longer hold and is not known to have failed since. */
function useOld(live: LivePull): string | undefined {
  const now = useNow(live);
  const reading = live.pull?.reading;
  if (reading === undefined || live.problem !== undefined) return undefined;
  const going = reading.checks.some(({ state }) => GOING.has(state));
  if (!going && (reading.state === "merged" || reading.state === "closed"))
    return undefined;
  const age = now - Date.parse(reading.readAt);
  return age > (going ? OLD_GOING_MS : OLD_MS)
    ? `read ${agoWords(age)}`
    : undefined;
}

/** After a fact: when it was read, where that is too long ago to be taken for how it stands. */
function OldNote({ live }: { readonly live: LivePull }) {
  const old = useOld(live);
  return old === undefined ? null : <FactNote text={` · ${old}`} />;
}

function Read(props: {
  readonly live: LivePull;
  readonly reading: ReadingData;
  readonly title: string;
}) {
  const { live, reading, title } = props;
  const now = useNow(live);
  const readAt = Date.parse(reading.readAt);
  const old = useOld(live);
  const stale = live.problem !== undefined || old !== undefined;
  const age = agoWords(now - readAt);
  return (
    <PullChecks
      title={title}
      tally={tallyWords(reading)}
      age={
        <>
          <Commit of={reading.commit} /> · read {age}
        </>
      }
    >
      {live.problem !== undefined && (
        <PullNote tone="warn">
          This is what was read {age} and may have changed since:{" "}
          {reasonWords(live.problem)}.
        </PullNote>
      )}
      <Landed live={live} />
      <OtherCommit reading={reading} />
      {/* A check is known to have been under way when it was read, and not since. */}
      <Listed reading={reading} at={stale ? readAt : now} stale={stale} />
    </PullChecks>
  );
}

/** Under the head of the card: the description and the checks, or why there are none. */
export function PullLive(props: {
  readonly live: LivePull;
  readonly number: number;
}) {
  const { live, number } = props;
  const title = `CI checks on #${number}`;
  const reading = live.pull?.reading;
  if (reading === undefined)
    return live.problem === undefined ? (
      <>
        <PullWords />
        <PullChecks title={title} tally="Reading them from the forge">
          <Landed live={live} />
        </PullChecks>
      </>
    ) : (
      <PullChecks title={title} tally="not read">
        <PullNote tone="warn">
          The checks cannot be shown: {reasonWords(live.problem)}.
        </PullNote>
        <Landed live={live} />
      </PullChecks>
    );
  return (
    <>
      {reading.body.trim() === "" ? null : (
        <PullWords>
          <AgentText>
            <Markdown ofPull text={reading.body} />
          </AgentText>
        </PullWords>
      )}
      <Read live={live} reading={reading} title={title} />
    </>
  );
}

type Delivery = NonNullable<TaskData["delivery"]>;

/** Whether this visit was the last to deliver to that pull request: only its card is live. */
export function useIsLatest(task: TaskData, url: string, n: number): boolean {
  const { ask } = useServices();
  const { data } = useQuery(courseQuery(ask, task.factory.id, task.id));
  const last = data?.visits.findLast(
    ({ delivery }) => delivery?.pullRequest?.url === url,
  );
  return last === undefined || last.n === n;
}

/** Among the facts: how the pull request stands, after its number. */
export function PullStateFact(props: {
  readonly task: TaskData;
  readonly delivery: Delivery;
}) {
  const live = useLivePull(props.task, props.delivery.url);
  const word = pullWord(live) ?? (props.delivery.draft ? "Draft" : undefined);
  return word === undefined ? null : (
    <>
      <FactNote text={` · ${word.toLowerCase()}`} />
      <OldNote live={live} />
    </>
  );
}

/** Among the facts: how the checks stand. */
export function ChecksFact(props: {
  readonly task: TaskData;
  readonly url: string;
}) {
  const live = useLivePull(props.task, props.url);
  const reading = live.pull?.reading;
  if (reading === undefined)
    return (
      <FactNote text={live.problem === undefined ? "Reading…" : "Not read"} />
    );
  return (
    <>
      {factWords(reading)}
      {live.problem !== undefined && <FactNote text=" · not up to date" />}
      <OldNote live={live} />
    </>
  );
}

/** The pull request among what the task left, with what the forge says of it. */
function PullArtifact(props: {
  readonly task: TaskData;
  readonly delivery: Delivery;
}) {
  const { task, delivery } = props;
  const live = useLivePull(task, delivery.url);
  const old = useOld(live);
  const reading = live.pull?.reading;
  const checks =
    reading !== undefined
      ? checksWords(reading)
      : live.problem === undefined
        ? "reading its checks"
        : "checks not read";
  return (
    <PullEntry
      number={delivery.number}
      title={reading?.title ?? "Pull request"}
      text={[
        pullWord(live) ?? (delivery.draft ? "Draft" : "Delivered"),
        checks,
        ...(reading !== undefined && live.problem !== undefined
          ? ["not up to date"]
          : []),
        ...(old === undefined ? [] : [old]),
      ].join(" · ")}
      url={delivery.url}
    />
  );
}

/** Under the pictures: what of them the page cannot do, and where each is to be seen. */
const shotsNote = ({ shots, sheet }: ReturnType<typeof useMade>) =>
  shots.length === 0
    ? undefined
    : sheet === undefined
      ? "Not built yet: opening a picture. This task has no evidence sheet that would hold them."
      : "Not built yet: a picture by itself. The evidence sheet holds each one.";

/** What the task was given and what it left, in the column beside it: one list, by kind. */
export function Artifacts(props: { readonly task: TaskData }) {
  const { task } = props;
  const [place] = useTaskPlace(task.factory.id, task.id);
  const documents = task.documents ?? [];
  const leftOut = task.documentsLeftOut ?? [];
  const commits = useCommits(task) ?? [];
  const made = useMade(task);
  const pages = documents.length + madeCount(made);
  const listed = pages + leftOut.length + commits.length + made.shots.length;
  if (task.delivery === undefined && listed === 0)
    return (
      <ArtifactList note="Nothing yet. The pull request and any documents a stage saves show up here." />
    );
  return (
    <ArtifactList
      note={shotsNote(made)}
      foot={commits.length > 0 && <ChangeWays task={task} commits={commits} />}
    >
      {task.delivery !== undefined && (
        <>
          <ArtifactsHead text="Pull request" count={1} />
          <PullArtifact task={task} delivery={task.delivery} />
        </>
      )}
      {pages + leftOut.length > 0 && (
        <ArtifactsHead text="Documents" count={pages} />
      )}
      {documents.map((one) => (
        <DocumentEntry
          key={one.name}
          title={one.kind === "html" ? one.title || one.name : one.name}
          text={documentWords(one)}
          detail={documentWords(one, String)}
          look={one.kind === "html" ? "page" : "text"}
          open={place.view === "documents" && place.doc === one.name}
          to={taskPlaceAddress(task.factory.id, task.id, {
            view: "documents",
            doc: one.name,
          })}
        />
      ))}
      <MadeEntries task={task} made={made} place={place} />
      {leftOut.map((one) => (
        <LeftOutEntry
          key={`${one.stage} ${one.path}`}
          path={one.path}
          stage={one.stage}
          reason={one.reason}
        />
      ))}
      <Screenshots task={task} made={made} place={place} />
    </ArtifactList>
  );
}
