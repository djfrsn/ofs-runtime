/**
 * A command stage among what happened: its row and what it left in the log, the runs of one that
 * was run more than once, and the card of one that waits to be run again.
 */
import { useEffect, useMemo, useState } from "react";
import { timeText } from "../../kit/format.ts";
import { Link } from "../../kit/link.tsx";
import {
  RuntimeRow,
  StageLog,
  StageNote,
  StageStep,
  StageSteps,
  StepLine,
  StepMore,
  StepOff,
  StepRun,
} from "../../kit/stage-body.tsx";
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
import { taskAddress } from "../../shell/address.ts";
import { bodyEnd } from "./course-delivery.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { CommandData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { between, durationText } from "./words.ts";

type RunData = CommandData["runs"][number];
type WaitData = NonNullable<CommandData["wait"]>;

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/**
 * The server's time, carried on by this machine's clock since the answer came: a time that counts
 * down goes on between two answers. Each second it is read again.
 */
export function useClock(now: string): number {
  const from = useMemo(
    () => ({ server: Date.parse(now) || Date.now(), here: Date.now() }),
    [now],
  );
  const [, beat] = useState(0);
  useEffect(() => {
    const beating = setInterval(() => beat((count) => count + 1), SECOND);
    return () => clearInterval(beating);
  }, []);
  return from.server + (Date.now() - from.here);
}

/** `14:20`, where the reader is. */
const clock = (at: string) => timeText(at).slice(11, 16);

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** How a run ended: its exit code and what the stage's map makes of it. */
export function runWords(run: RunData): string {
  if (run.endedAt === undefined) return "running";
  const code =
    run.timedOut === true
      ? "timed out"
      : run.exitCode === null || run.exitCode === undefined
        ? "no exit code"
        : `exit ${run.exitCode}`;
  return [
    code,
    run.result,
    run.durationMs === undefined ? undefined : durationText(run.durationMs),
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

const failed = (run: RunData) =>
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
  if (command.runs.length === 1) return runWords(last);
  const over = durationText(between(first.startedAt, last.endedAt));
  const how = last.result === "success" && !reopened ? "Succeeded" : "Ended";
  return `${how} after ${over} · ran ${plural(command.runs.length, "time")}`;
}

/** A time left, to the second under an hour; what is past is due. */
export const left = (ms: number) => (ms <= 0 ? "now" : durationText(ms));

/** How long it has waited: to the minute, so that it changes once a minute. */
const waited = (ms: number) =>
  ms < MINUTE ? durationText(ms) : durationText(ms - (ms % MINUTE));

/** The most runs the strip draws: the last of them. */
const DRAWN = 30;

function Waiting(props: {
  readonly visit: CoursePart;
  readonly command: CommandData;
  readonly wait: WaitData;
  readonly now: string;
}) {
  const { visit, command, wait } = props;
  const at = useClock(props.now);
  const since = Date.parse(wait.firstStartedAt) || Date.parse(wait.at);
  const due = Date.parse(wait.dueAt);
  const every = durationText(wait.intervalSeconds * SECOND);
  const ended = command.runs.filter((run) => run.endedAt !== undefined);
  const drawn = ended.slice(-DRAWN);
  const last = ended.at(-1);
  const limit =
    wait.timeoutSeconds === undefined
      ? undefined
      : wait.timeoutSeconds * SECOND;
  return (
    <WaitCard
      name={visit.stage}
      chip="runtime · wait"
      since={waited(Math.max(0, at - since))}
    >
      <WaitLead note={wait.note}>
        The runtime starts <code>{command.command}</code> again after {every},
        for as long as the command asks for it.
      </WaitLead>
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
      {last !== undefined && (
        <WaitLast
          title={`Last ran · ${waited(Math.max(0, at - Date.parse(last.endedAt ?? last.startedAt)))} ago`}
        >
          <WaitChip
            end={failed(last) ? "fail" : "wait"}
            text={runWords(last)}
          />
          {last.reason !== undefined && (
            <WaitChip end="wait" text={last.reason} />
          )}
          <WaitChip end="off" text="what the command saw, check by check" />
        </WaitLast>
      )}
      <WaitOutcomes
        rows={[
          {
            when: "Each end",
            then: "Where the task goes after each end of the command",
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
          about={`end the waiting of ${visit.stage}`}
        />
        <WaitOff
          look="plain"
          text="Poll now"
          about={`start the command of ${visit.stage} now`}
        />
      </WaitFoot>
    </WaitCard>
  );
}

/** The way to what a run wrote: the event that ended it, where the log has one. */
function Log(props: { readonly run: RunData; readonly task: TaskData }) {
  const { run, task } = props;
  const took =
    run.durationMs === undefined ? "" : ` · ${durationText(run.durationMs)}`;
  return (
    <StageLog
      way={
        run.event === undefined ? (
          <StepOff text="Log" about="the output of the command" />
        ) : (
          <Link
            small
            text="Log"
            to={{
              kind: "inside",
              path: taskAddress(task.factory.id, task.id, run.event),
            }}
          />
        )
      }
      text={`${took} · stays in the log, no agent sees it`}
    />
  );
}

export function CommandBody(props: {
  readonly visit: CoursePart;
  readonly command: CommandData;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { visit, command, task, now } = props;
  const { runs, wait } = command;
  if (wait !== undefined)
    return <Waiting visit={visit} command={command} wait={wait} now={now} />;
  const last = runs.at(-1);
  const first = runs[0];
  const bad = last !== undefined && failed(last);
  return (
    <>
      <RuntimeRow
        name={visit.stage}
        tile={runs.length > 1 ? "wait" : "command"}
        words={commandWords(
          command,
          visit.row?.words ?? "",
          visit.reopened !== undefined,
        )}
        end={
          bad
            ? "fail"
            : visit.reopened !== undefined
              ? "stopped"
              : bodyEnd(visit.row?.end)
        }
      />
      {runs.length > 1 && first !== undefined && last !== undefined && (
        <StageSteps label={`The runs of ${visit.stage}, visit ${visit.n}`}>
          <StageStep
            end={last.endedAt === undefined ? "live" : bad ? "fail" : "done"}
            title={
              <>
                Ran <code>{command.command}</code> {runs.length} times
              </>
            }
            took={
              last.endedAt === undefined
                ? "live"
                : durationText(between(first.startedAt, last.endedAt))
            }
          >
            <StepLine>
              From {clock(first.startedAt)} · the last time: {runWords(last)}
              {last.reason !== undefined && ` · ${last.reason}`}
            </StepLine>
            <StepMore text={`Show all ${runs.length} times`}>
              {runs.map((run) => (
                <StepRun
                  key={run.run}
                  name={`Run ${run.run}`}
                  text={`${clock(run.startedAt)} · ${runWords(run)}${run.reason === undefined ? "" : ` · ${run.reason}`}`}
                  fail={failed(run)}
                />
              ))}
            </StepMore>
          </StageStep>
        </StageSteps>
      )}
      {last !== undefined && last.endedAt !== undefined && (
        <Log run={last} task={task} />
      )}
      {last?.reason !== undefined && runs.length === 1 && (
        <StageNote icon="cross" fail={bad}>
          {last.reason}
        </StageNote>
      )}
      {visit.reopened !== undefined && (
        <StageNote icon="cross" fail>
          After this command ended, the gate <b>{visit.reopened}</b> was opened
          again. Why is in what the gate presents, below.
        </StageNote>
      )}
    </>
  );
}
