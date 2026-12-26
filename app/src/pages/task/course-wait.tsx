/**
 * A command stage among what happened: its row, and the card of one that waits to be run again.
 * What it did stands under its row when that is opened (`opened.tsx`).
 */
import { timeText } from "../../kit/format.ts";
import type { LineFact } from "../../kit/line-facts.tsx";
import { SaysMore } from "../../kit/says-more.tsx";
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
  WaitRuns,
  WaitTile,
  WaitTiles,
} from "../../kit/wait-card.tsx";
import { useClock } from "../../shell/clock.ts";
import { bodyEnd } from "./course-delivery.tsx";
import { type CoursePart, followedFacts } from "./course-fold.ts";
import type { CommandData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { type RowSaid, StageSays } from "./stage-now.tsx";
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
export function runEnd(run: RunData): string {
  if (run.endedAt === undefined) return "running";
  if (run.result === "success") return "succeeded";
  const code =
    run.timedOut === true
      ? "timed out"
      : run.exitCode === null || run.exitCode === undefined
        ? "no exit code"
        : `exit ${run.exitCode}`;
  return joined(code, run.result);
}

/** The same with how long it took. */
export const runWords = (run: RunData): string =>
  joined(runEnd(run), run.endedAt === undefined ? undefined : runTook(run));

export const failed = (run: RunData) =>
  run.endedAt !== undefined &&
  run.result !== "success" &&
  run.result !== "retry";

/** How a run ended, in a word or two: the stage's own word for it, where that says more. */
function endWord({ timedOut, result }: RunData): string {
  if (timedOut === true) return "Timed out";
  return result === undefined || /^fail(ed|ure)?$/.test(result)
    ? "Failed"
    : stageName(result);
}

/** The exit code of a run and how long it took. */
function runFacts(run: RunData): LineFact[] {
  const { exitCode } = run;
  const took = runTook(run);
  return [
    ...(exitCode === null || exitCode === undefined
      ? []
      : [{ label: "Exit code", value: exitCode }]),
    ...(took === undefined ? [] : [{ label: "Took", value: took }]),
  ];
}

/**
 * What the row says while its stage is open: how long it took stands over it, and its runs under
 * it. That it succeeded says the mark at the end of the row.
 */
function commandBrief(command: CommandData, said: string, reopened: boolean) {
  const last = command.runs.at(-1);
  if (last?.endedAt === undefined) return said;
  if (last.result === "success") return reopened ? "Ended" : "";
  return command.runs.length === 1 ? endWord(last) : "Ended";
}

/** What the command came to: the one thing the row of its stage says, and the rest for its card. */
export function commandSaid(
  command: CommandData,
  said: string,
  reopened = false,
): RowSaid {
  const last = command.runs.at(-1);
  if (last === undefined || last.endedAt === undefined)
    return { words: said, facts: [] };
  const first = command.runs[0] ?? last;
  if (command.runs.length === 1) {
    if (last.result !== "success")
      return { words: endWord(last), facts: runFacts(last) };
    const took = runTook(last);
    // The mark at the end of the row says that it succeeded.
    if (!reopened) return { words: took ?? "", facts: [] };
    return {
      words: took === undefined ? "Ended" : `Ended after ${took}`,
      facts: [],
    };
  }
  const over = durationText(between(first.startedAt, last.endedAt));
  const how = last.result === "success" && !reopened ? "Succeeded" : "Ended";
  return {
    words: `${how} after ${over}`,
    facts: [{ label: "Runs", value: command.runs.length }],
  };
}

/** A time left, to the second under an hour; what is past is due. */
const left = (ms: number) => (ms <= 0 ? "now" : durationText(ms));

/** `in 3m`, or that it is due. */
const dueIn = (ms: number) => (ms <= 0 ? "Now" : `in ${durationText(ms)}`);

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

/** What a line about the wait leaves out: how often it runs, how many times it did, and what is due. */
function waitFacts(command: CommandData, wait: WaitData, at: number) {
  const { ended, since, due, limit } = waitTimes(command, wait);
  const most = wait.maxRuns === undefined ? "" : ` of ${wait.maxRuns}`;
  const facts: LineFact[] = [
    { label: "Interval", value: durationText(wait.intervalSeconds * SECOND) },
    { label: "Runs", value: `${ended.length}${most}` },
    {
      label: "Next run",
      value: Number.isNaN(due) ? "Not known" : dueIn(due - at),
    },
  ];
  return limit === undefined
    ? facts
    : [...facts, { label: "Times out", value: dueIn(since + limit - at) }];
}

/** A run in the strip, whose title has a line for each fact. */
const runTitle = (run: RunData) =>
  [
    `Run: ${run.run}`,
    `Started: ${clock(run.startedAt)}`,
    `Result: ${run.result === "success" ? "Succeeded" : endWord(run)}`,
    ...runFacts(run).map(({ label, value }) => `${label}: ${value}`),
  ].join("\n");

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
          ? `The last ${drawn.length} of ${ended.length}`
          : `${ended.length} so far`
      }
      label={`${plural(ended.length, "run")} of the command so far`}
      runs={drawn.map((run) => ({
        title: runTitle(run),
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
  const { reason } = run;
  const word = endWord(run);
  const facts =
    reason === undefined
      ? runFacts(run)
      : [{ label: "Result", value: word }, ...runFacts(run)];
  return (
    <WaitLast title={`Last ran ${ago} ago`}>
      <SaysMore facts={facts}>
        <WaitChip end={failed(run) ? "fail" : "wait"} text={reason ?? word} />
      </SaysMore>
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
      visit={visit.visit}
      chip="runtime"
      state={
        <StageSays
          live
          task={task}
          now={props.now}
          said={{ words: "", facts: waitFacts(command, wait, at) }}
        >
          {({ words, facts }) => <SaysMore facts={facts}>{words}</SaysMore>}
        </StageSays>
      }
    >
      <WaitLead note={wait.note}>
        The runtime starts <code>{command.command}</code> again after{" "}
        {durationText(wait.intervalSeconds * SECOND)}, for as long as the
        command asks for it.
      </WaitLead>
      <Tiles {...props} at={at} />
      <Runs {...props} />
      {last !== undefined && <Last run={last} at={at} />}
      <WaitNote>
        If the runner restarts, this wait goes on at the recorded time. One that
        came due meanwhile happens once, when the runner is back.
      </WaitNote>
      <WaitFoot text="No agent is running. Waiting costs nothing." />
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

/** The row of a command that ended, or that is under way. */
function Ended(props: CommandProps) {
  const { visit, command, task, fold } = props;
  const { runs } = command;
  const last = runs.at(-1);
  const bad = last !== undefined && failed(last);
  const reopened = visit.reopened !== undefined;
  const { words = "", brief = words } = visit.row ?? {};
  const said =
    fold?.open === true
      ? { words: commandBrief(command, brief, reopened), facts: [] }
      : commandSaid(command, words, reopened);
  return (
    <StageSays
      live={visit.row?.live === true && last?.endedAt === undefined}
      task={task}
      now={props.now}
      said={{
        words: said.words,
        facts: [...said.facts, ...followedFacts(visit.followedBy)],
      }}
    >
      {(row) => (
        <RuntimeRow
          name={visit.stage}
          visit={visit.visit}
          tile={runs.length > 1 ? "wait" : "command"}
          {...row}
          fold={fold}
          end={bad ? "fail" : reopened ? "stopped" : bodyEnd(visit.row?.end)}
        />
      )}
    </StageSays>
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
