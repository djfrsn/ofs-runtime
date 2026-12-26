/** What several parts of a task's page say alike: its state as a pill, and a command behind a button. */
import type { ReactNode } from "react";
import {
  nowWords,
  PAUSED,
  queuedFor,
  STARTING,
  YOURS,
} from "../../data/doing.ts";
import { isPaused, waitOf } from "../../data/under-way.ts";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { PlainPill } from "../../kit/record.tsx";
import type { State } from "../../kit/state-mark.tsx";
import { Text } from "../../kit/text.tsx";
import { useClock } from "../../shell/clock.ts";
import { isStarting } from "./path.ts";
import type { TaskData } from "./reads.ts";
import { timeWords } from "./state-time.ts";

/** The mark of a state and its word; `none` is a state that has no mark. */
interface PillWords {
  readonly state: State | "none";
  readonly word: string;
  /** What the word means, as its title. */
  readonly detail?: string | undefined;
  /** Nothing works on it until a runner is there. */
  readonly off?: true;
  /** Its word says "for" itself, so its time stands after a dot. */
  readonly waits?: true;
}

/** The first characters of a digest, as the design writes one. */
export const short = (digest: string | undefined) => (digest ?? "").slice(0, 6);

const OF_STATUS = {
  waiting_gate: { state: "warn", word: YOURS.waiting },
  failed: { state: "fail", word: "Failed" },
  completed: { state: "ok", word: "Completed" },
  running: { state: "run", word: "Running" },
  waiting_retry: { state: "none", word: "Waiting" },
  queued: { state: "none", word: "Queued" },
  cancelled: { state: "none", word: "Cancelled" },
} satisfies Record<TaskData["status"], PillWords>;

/** The state of a task as a pill: its mark, and its word. What it waits for has its details at `now`. */
function pillOf(task: TaskData, now?: string): PillWords {
  if ((task.holds?.length ?? 0) > 0 && !task.finishedAt)
    return { state: "held", word: "Held" };
  if (isPaused(task)) return { state: "none", ...PAUSED, off: true };
  if (task.blocked && task.status === "waiting_gate")
    return { state: "warn", word: YOURS.blocked };
  const wait = waitOf(task);
  // The command that waits for a merge is started again and again: it is the person it waits for.
  if (wait === "person") return OF_STATUS.waiting_gate;
  if (wait === "step") {
    const { state: word, now: detail } = nowWords(task, now ?? task.createdAt);
    return {
      state: "none",
      word,
      waits: true,
      ...(now !== undefined && { detail }),
    };
  }
  if (isStarting(task)) return { state: "run", word: STARTING };
  if (task.status === "queued")
    return { ...OF_STATUS.queued, detail: queuedFor(task.runtimeAlive) };
  return OF_STATUS[task.status];
}

/** The time of the answer the task is from, and when that came: what the state counts on from. */
export interface AnsweredAt {
  readonly now: string;
  readonly cameAt: number;
}

/** The words of a state with the time it counts, which goes on while one looks. */
function Counted(props: {
  readonly task: TaskData;
  readonly at: AnsweredAt;
  readonly children: (time: string | undefined) => ReactNode;
}) {
  const now = useClock(props.at.now, props.at.cameAt);
  return props.children(timeWords(props.task, now));
}

/** With `at` its words have the time too: `Running for 1h 32m`. */
function StatePill(props: {
  readonly task: TaskData;
  readonly at: AnsweredAt | undefined;
}) {
  const { task, at } = props;
  if (at === undefined) return <Pill {...pillOf(task)} />;
  return (
    <Counted task={task} at={at}>
      {(time) => {
        const { word, ...pill } = pillOf(task, at.now);
        const said =
          pill.waits && time !== undefined
            ? `${word} · ${time.replace(/^for /, "")}`
            : joined(word, time);
        return <Pill {...pill} word={said} />;
      }}
    </Counted>
  );
}

const joined = (word: string, time: string | undefined) =>
  time === undefined ? word : `${word} ${time}`;

function Pill({ state, word, detail, off }: PillWords) {
  if (state === "none")
    return (
      <PlainPill
        text={word}
        {...(detail !== undefined && { detail })}
        {...(off && { icon: "power" })}
      />
    );
  return (
    <StatusPill
      state={state}
      word={word}
      detail={detail}
      {...(state === "held" ? {} : { mark: "dot" })}
    />
  );
}

const BY_HAND = "Finished by hand";

const HandPill = (props: {
  readonly text: string;
  readonly code?: string | undefined;
}) => <PlainPill good icon="hand" {...props} detail="Landed by a person" />;

/**
 * How the task stands, as pills. A task a person landed says that in place of its status; one the
 * runner found landed keeps its status and is resolved. With `at`, as in the head of the page, the
 * state has its time, and what a person landed the commit they named.
 */
export function EndPills(props: {
  readonly task: TaskData;
  readonly at?: AnsweredAt;
}) {
  const { task, at } = props;
  const hand = task.finishedByHand;
  if (hand !== undefined) {
    if (at === undefined) return <HandPill text={BY_HAND} />;
    const code = hand.commit?.slice(0, 7);
    return (
      <Counted task={task} at={at}>
        {(time) => {
          const text = joined(BY_HAND, time);
          return (
            <HandPill
              text={code === undefined ? text : `${text} ·`}
              code={code}
            />
          );
        }}
      </Counted>
    );
  }
  return (
    <>
      <StatePill task={task} at={at} />
      {task.nearMatch !== undefined && (
        <>
          {" "}
          <PlainPill
            good
            text="Looks finished"
            detail="Most of the work found in a commit"
          />
        </>
      )}
      {task.resolved !== undefined && (
        <>
          {" "}
          <PlainPill icon="check" text="Resolved" />
        </>
      )}
    </>
  );
}

/** A button that shows the command which does what its words say. */
export const CommandButton = (props: {
  readonly text: ReactNode;
  readonly look?: "primary" | "secondary" | "ghost";
  readonly size?: "small" | undefined;
  readonly icon?: ReactNode;
  /** After its text, for who does not see where it stands. */
  readonly spoken?: string | undefined;
  readonly title: string;
  readonly about: string;
  readonly command: string;
}) => (
  <Popover
    title={props.title}
    trigger={
      <Button look={props.look ?? "secondary"} size={props.size}>
        {props.icon}
        {props.text}
        {props.spoken !== undefined && (
          <span className="kit-spoken">: {props.spoken}</span>
        )}
      </Button>
    }
  >
    <Text text={props.about} />
    <Command command={props.command} />
  </Popover>
);

export const IN_TERMINAL = "In your terminal:";
