/**
 * A command stage among what happened: its row, and the card of one that waits to be run again.
 * What it did stands under its row when that is opened (`opened.tsx`).
 */
import { timeText } from "../../kit/format.ts";
import { RuntimeRow } from "../../kit/stage-body.tsx";
import type { StageFold } from "../../kit/stage-list.tsx";
import {
  WaitBar,
  WaitCard,
  WaitChip,
  WaitFoot,
  WaitLast,
  WaitLead,
  WaitNote,
  WaitOff,
  WaitOutcomes,
  WaitRuns,
  WaitTile,
  WaitTiles,
} from "../../kit/wait-card.tsx";
import { useClock } from "../../shell/clock.ts";
import { bodyEnd } from "./course-delivery.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { CommandData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { StageNow, StageSays } from "./stage-now.tsx";
import { between, durationText } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

type RunData = CommandData["runs"][number];
type WaitData = NonNullable<CommandData["wait"]>;

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** `14:20`, where the reader is. */
const clock = (at: string) => timeText(at).slice(11, 16);

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

const joined = (...parts: readonly (string | undefined)[]) =>
  parts.filter((part) => part !== undefined).join(" · ");

/** How long a run took; of one that succeeded only from a second on, as less says nothing. */
const runTook = ({ durationMs, result }: RunData) =>
  durationMs === undefined || (result === "success" && durationMs < SECOND)
    ? undefined
    : durationText(durationMs);

/** How a run ended: that it succeeded, or its exit code and what the stage's map makes of it. */
export function runWords(run: RunData): string {
  if (run.endedAt === undefined) return "running";
  if (run.result === "success") return joined("succeeded", runTook(run));
  const code =
    run.timedOut === true
      ? "timed out"
      : run.exitCode === null || run.exitCode === undefined
        ? "no exit code"
        : `exit ${run.exitCode}`;
  return joined(code, run.result, runTook(run));
}

export const failed = (run: RunData) =>
  run.endedAt !== undefined &&
  run.result !== "success" &&
  run.result !== "retry";

/** What the command came to, for the row of its stage. */
export function commandWords(
  command: CommandData,
  said: string,
  reopened = false,
): string {
  const last = command.runs.at(-1);
  if (last === undefined || last.endedAt === undefined) return said;
  const first = command.runs[0] ?? last;
  if (command.runs.length === 1) {
    if (last.result !== "success") return runWords(last);
    // The mark at the end of the row says that it succeeded.
    return reopened ? joined("Ended", runTook(last)) : (runTook(last) ?? "");
  }
  const over = durationText(between(first.startedAt, last.endedAt));
  const how = last.result === "success" && !reopened ? "Succeeded" : "Ended";
  return `${how} after ${over} · ran ${plural(command.runs.length, "time")}`;
}

/** A time left, to the second under an hour; what is past is due. */
const left = (ms: number) => (ms <= 0 ? "now" : durationText(ms));

/** How long it has waited: to the minute, so that it changes once a minute. */
const waited = (ms: number) =>
  ms < MINUTE ? durationText(ms) : durationText(ms - (ms % MINUTE));

/** The most runs the strip draws: the last of them. */
const DRAWN = 30;

interface WaitingProps {
  readonly task: TaskData;
  readonly visit: CoursePart;
  readonly command: CommandData;
  readonly wait: WaitData;
  readonly now: string;
}

/** The runs that ended, and the times the card counts from and to. */
function waitTimes(command: CommandData, wait: WaitData) {
  const ended = command.runs.filter((run) => run.endedAt !== undefined);
  return {
    ended,
    since: Date.parse(wait.firstStartedAt) || Date.parse(wait.at),
    due: Date.parse(wait.dueAt),
    limit:
      wait.timeoutSeconds === undefined
        ? undefined
        : wait.timeoutSeconds * SECOND,
  };
}

/** The three numbers of a wait: the next start, the end of the waiting, the runs. */
function Tiles(props: WaitingProps & { readonly at: number }) {
  const { command, wait, at } = props;
  const { ended, since, due, limit } = waitTimes(command, wait);
  return (
    <WaitTiles>
      <WaitTile
        label="Runs again in"
        value={Number.isNaN(due) ? "not known" : left(due - at)}
      />
      <WaitTile
        label="Times out in"
        value={limit === undefined ? "No limit" : left(since + limit - at)}
      >
        {limit !== undefined && (
          <WaitBar
            label="Time used before the waiting ends"
            done={at - since}
            total={limit}
          />
        )}
      </WaitTile>
      <WaitTile
        label="Runs so far"
        value={String(ended.length)}
        of={wait.maxRuns === undefined ? undefined : `of ${wait.maxRuns}`}
      />
    </WaitTiles>
  );
}

/** The strip of the runs that ended, the last of them drawn. */
function Runs({ command, wait }: WaitingProps) {
  const { ended, due } = waitTimes(command, wait);
  const drawn = ended.slice(-DRAWN);
  const last = drawn.at(-1);
  return (
    <WaitRuns
      title="Runs"
      note={
        ended.length > drawn.length
          ? `${ended.length} so far · the last ${drawn.length} are drawn`
          : `${ended.length} so far`
      }
      label={`${plural(ended.length, "run")} of the command so far`}
      runs={drawn.map((run) => ({
        title: `Run ${run.run} · ${clock(run.startedAt)} · ${runWords(run)}`,
        fail: failed(run),
      }))}
      first={drawn[0] && clock(drawn[0].startedAt)}
      last={drawn.length > 2 && last ? clock(last.startedAt) : undefined}
      next={
        Number.isNaN(due)
          ? "The next run"
          : `The next run is due at ${clock(wait.dueAt)}`
      }
    />
  );
}

/** What the last run that ended said. */
function Last(props: { readonly run: RunData; readonly at: number }) {
  const { run, at } = props;
  const ago = waited(
    Math.max(0, at - Date.parse(run.endedAt ?? run.startedAt)),
  );
  return (
    <WaitLast title={`Last ran · ${ago} ago`}>
      <WaitChip end={failed(run) ? "fail" : "wait"} text={runWords(run)} />
      {run.reason !== undefined && <WaitChip end="wait" text={run.reason} />}
      <WaitChip end="off" text="what the command saw, check by check" />
    </WaitLast>
  );
}

function Waiting(props: WaitingProps) {
  const { visit, command, wait, task } = props;
  const at = useClock(props.now);
  const { ended } = waitTimes(command, wait);
  const last = ended.at(-1);
  return (
    <WaitCard
      name={visit.stage}
      chip="runtime · wait"
      state={<StageNow task={task} now={props.now} before="" />}
    >
      <WaitLead note={wait.note}>
        The runtime starts <code>{command.command}</code> again after{" "}
        {durationText(wait.intervalSeconds * SECOND)}, for as long as the
        command asks for it.
      </WaitLead>
      <Tiles {...props} at={at} />
      <Runs {...props} />
      {last !== undefined && <Last run={last} at={at} />}
      <WaitOutcomes
        rows={[
          {
            when: "Each end",
            goes: "Where the task goes after each end of the command",
            off: true,
          },
        ]}
      />
      <WaitNote>
        If the runner restarts, this wait goes on at the recorded time. One that
        came due meanwhile happens once, when the runner is back.
      </WaitNote>
      <WaitFoot text="No agent is running. Waiting costs nothing.">
        <WaitOff
          look="quiet"
          text="Stop waiting…"
          about={`end the waiting of ${stageName(visit.stage)}`}
        />
        <WaitOff
          look="plain"
          text="Poll now"
          about={`start the command of ${stageName(visit.stage)} now`}
        />
      </WaitFoot>
    </WaitCard>
  );
}

interface CommandProps {
  readonly visit: CoursePart;
  readonly command: CommandData;
  readonly task: TaskData;
  readonly now: string;
  readonly fold?: StageFold | undefined;
}

const endedWords = (visit: CoursePart, command: CommandData) =>
  joined(
    commandWords(
      command,
      visit.row?.words ?? "",
      visit.reopened !== undefined,
    ) || undefined,
    visit.followedBy,
  );

/** The row of a command that ended, or that is under way. */
function Ended(props: CommandProps) {
  const { visit, command, task } = props;
  const { runs } = command;
  const last = runs.at(-1);
  const bad = last !== undefined && failed(last);
  return (
    <RuntimeRow
      name={visit.stage}
      tile={runs.length > 1 ? "wait" : "command"}
      words={
        <StageSays
          live={last?.endedAt === undefined ? visit.row?.live : undefined}
          task={task}
          now={props.now}
        >
          {endedWords(visit, command)}
        </StageSays>
      }
      fold={props.fold}
      end={
        bad
          ? "fail"
          : visit.reopened !== undefined
            ? "stopped"
            : bodyEnd(visit.row?.end)
      }
    />
  );
}

export function CommandBody(props: CommandProps) {
  const { visit, command, task, now } = props;
  return command.wait === undefined ? (
    <Ended {...props} />
  ) : (
    <Waiting
      task={task}
      visit={visit}
      command={command}
      wait={command.wait}
      now={now}
    />
  );
}
