/**
 * Pausing a task, stopping it and resuming it from its page (`ofs pause`, `ofs stop <task>`,
 * `ofs resume`), and the card that says who paused it. Each button is there only while its command
 * does something: Stop while a runner has a step of the task, Resume while the task is paused.
 */
import type { TaskCommand } from "../../data/acts.ts";
import {
  heldWord,
  type PauseData,
  pausedBy,
  pauseOf,
} from "../../data/held-words.ts";
import { HoldCard, HoldText } from "../../kit/gate-card.tsx";
import { stageName } from "../../kit/stage-words.ts";
import {
  ActButton,
  type Asked,
  hasEnded,
  type TaskActing,
  useTaskAct,
} from "./act.tsx";
import { pauseCommand, resumeCommand, stopCommand } from "./commands.ts";
import type { HoldData, TaskData } from "./reads.ts";
import { ago } from "./words.ts";

type Cuts = NonNullable<TaskData["cuts"]>;

/** What goes with the command: a person may leave the note out, and so may a delegate. */
const noteFor = (
  what: string,
  act: (note: string) => TaskCommand,
): NonNullable<Asked["words"]> => ({
  label: "Note (optional)",
  hint: `Kept in the task's log with the ${what}.`,
  missing: undefined,
  // The most the server reads (`src/app/act.ts`).
  most: 100_000,
  act,
});

const STEPS = new Map([
  ["turn", "The agent's turn"],
  ["checks", "The check"],
  ["command", "The command"],
]);

/** `The agent's turn at Implement`. */
const stepWords = ({ step, stage }: Cuts) =>
  `${STEPS.get(step) ?? "Its step"}${stage === undefined ? "" : ` at ${stageName(stage)}`}`;

/** What a stop does to the step that runs now, and what a resume then does with it. */
function cutWords(cuts: Cuts): string {
  const step = stepWords(cuts);
  if (cuts.commandLost === true)
    return `${step} is stopped halfway and is not run again by itself, because it may have had effects. Once the task is resumed it fails with that reason, and Retry runs the command again. Pause lets the command end instead.`;
  if (cuts.step === "turn")
    return `${step} ends now and is not kept. Once the task is resumed, the turn is asked again in the same conversation. Pause lets the turn end instead.`;
  return `${step} ends now, and runs again once the task is resumed.`;
}

function StopButton(props: {
  readonly task: TaskData;
  readonly cuts: Cuts;
  readonly acting: TaskActing;
}) {
  const { task, cuts, acting } = props;
  const stop: TaskCommand = {
    act: "stop",
    ...(cuts.commandLost === true && { cutCommand: true }),
  };
  return (
    <ActButton
      key={`stop/${task.id}`}
      acting={acting}
      act={stop}
      look="ghost"
      text="Stop"
      title="Stop the task"
      command={stopCommand(task.id, cuts.commandLost === true)}
      ask={{
        title: "Stop this task?",
        description: cutWords(cuts),
        words: noteFor("stop", (note) => ({ ...stop, note })),
      }}
    />
  );
}

/** Pause, Stop and Resume in the head of a task that has not ended, each while it applies. */
export function PauseControls({ task }: { readonly task: TaskData }) {
  const acting = useTaskAct(task, "toast");
  if (hasEnded(task)) return null;
  const pause = pauseOf(task);
  const { cuts } = task;
  return (
    <>
      {pause === undefined ? (
        <ActButton
          key={`pause/${task.id}`}
          acting={acting}
          act={{ act: "pause" }}
          look="ghost"
          text="Pause"
          title="Pause the task"
          command={pauseCommand(task.id)}
          ask={{
            title: "Pause this task?",
            description:
              cuts === undefined
                ? "Nothing more starts for it until it is resumed."
                : `${stepWords(cuts)} ends and is kept. Nothing more starts until the task is resumed.`,
            words: noteFor("pause", (note) => ({ act: "pause", note })),
          }}
        />
      ) : (
        <ActButton
          key={`resume/${task.id}`}
          acting={acting}
          act={{ act: "resume" }}
          look="secondary"
          text="Resume"
          title="Resume the task"
          command={resumeCommand(task.id)}
        />
      )}
      {cuts !== undefined && pause?.how !== "stop" && (
        <StopButton task={task} cuts={cuts} acting={acting} />
      )}
    </>
  );
}

/** Who paused the task, since when and why; while its last step still runs, which one. */
export function PausedCard(props: {
  readonly hold: HoldData;
  readonly pause: PauseData;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { hold, pause, task, now } = props;
  const since = hold.since === undefined ? "" : ` · ${ago(hold.since, now)}`;
  const { cuts } = task;
  return (
    <HoldCard
      title={heldWord({ holds: [hold] })}
      beside={`${pausedBy(pause)}${since}`}
    >
      {pause.note !== undefined && <HoldText>{pause.note}</HoldText>}
      {pause.pausing === true && cuts !== undefined && (
        <HoldText>
          {pause.how === "stop"
            ? `${stepWords(cuts)} is being stopped.`
            : `${stepWords(cuts)} ends first.`}
        </HoldText>
      )}
    </HoldCard>
  );
}
