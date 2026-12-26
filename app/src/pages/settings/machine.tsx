/** Machine: the runner, where the factory is read from, the limits of a turn, schedules, history. */
import { useQuery } from "@tanstack/react-query";
import { ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Off } from "../../kit/off.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { placeOf } from "../../shell/places.ts";
import { RunnerButton } from "../../shell/runner-acts.tsx";
import { useServices } from "../../shell/services.ts";
import {
  OffSelect,
  Setting,
  SettingBadge,
  SettingBlock,
  SettingCode,
  SettingFacts,
  SettingsSection,
  SettingStepper,
  SettingSwitch,
  SettingValue,
} from "../../kit/settings.tsx";
import { OPEN_CONFIG, parallelTasks, useSettingActs } from "./acts.ts";
import type { GroupPart, Shown } from "./parts.ts";
import { sourceQuery } from "./reads.ts";
import { Slots } from "./slots.tsx";
import { isShared, slotsQuery } from "./slots-read.ts";
import { Source } from "./source.tsx";
import { HOME, secondsWords, sinceWords, turnWords } from "./words.ts";

/** How many tasks the factories without a number of slots of their own run at once, together. */
function ParallelTasks({ limits }: Shown["doctor"]) {
  const acting = useSettingActs();
  return (
    <>
      <Setting
        label="Parallel tasks"
        under={
          <>
            The factories without a number of slots of their own share it, and
            tasks beyond it wait in the queue. A change takes effect at once,
            for the tasks that wait already too, and no running task is stopped.
            It is <SettingCode text="limits.parallelRuns" /> in the machine
            config. {acting.off}
          </>
        }
      >
        {limits === undefined ? (
          <SettingValue text="The machine config cannot be read" look="quiet" />
        ) : (
          <SettingStepper
            value={limits.parallelRuns}
            about="How many tasks run at once"
            least="At least one task runs"
            off={acting.off}
            busy={acting.busy}
            onChange={(parallelRuns) =>
              acting.give(parallelTasks({ parallelRuns }))
            }
          />
        )}
      </Setting>
      {acting.off !== undefined && limits !== undefined && (
        <SettingBlock label="To change it, open the machine config in a terminal">
          <Command look="quiet" command={OPEN_CONFIG} />
        </SettingBlock>
      )}
    </>
  );
}

function LocalMachine({ doctor }: Shown) {
  const { runner, runtime, now } = doctor;
  const { ask } = useServices();
  const { data: slots } = useQuery(slotsQuery(ask));
  const running =
    runner.startedAt === undefined
      ? "The server does not say since when."
      : `Started ${sinceWords(runner.startedAt, now)} · ${runner.slotsUsed} ${runner.slotsUsed === 1 ? "task runs" : "tasks run"} now`;
  return (
    <SettingsSection
      title="Local machine"
      lead="The runner of this machine runs every task of this factory."
    >
      <Setting
        label="Local runner"
        under={
          runner.alive ? running : "No task starts or goes on until it runs."
        }
      >
        <SettingValue
          look="strong"
          dot={runner.alive}
          text={
            runner.alive
              ? `Online${runner.pid === undefined ? "" : ` · pid ${runner.pid}`}`
              : "Not running"
          }
        />
        <RunnerButton alive={runner.alive} size="setting" />
      </Setting>
      <Setting
        label="Data directory"
        under="Task history, logs and what the tasks wrote."
      >
        <SettingValue text={HOME} />
        <SettingBadge
          text={runtime.home === "default" ? "default" : "OFS_HOME"}
        />
        <Off
          size="setting"
          text="Reveal"
          look="ghost"
          about="opens the folder of the runtime's home"
        />
      </Setting>
      {isShared(slots) && <ParallelTasks {...doctor} />}
      <Setting
        label="Queue tasks while offline"
        under="A task that is queued while no runner runs waits, and starts when the runner comes back. Nothing needs to be turned on for it."
      >
        <SettingValue text="Always" look="quiet" />
        <SettingSwitch
          on
          off="Queued tasks always wait: there is no way to turn it off"
          about="Queue tasks while the runner is not running"
        />
      </Setting>
    </SettingsSection>
  );
}

/** Whose value a limit is: the factory's file sets it, or the runtime's own applies. */
const setBy = (set: boolean) =>
  set
    ? "The factory sets it for all its stages."
    : "The factory sets none for all its stages, so this is the runtime's.";

function TurnLimits({ factory }: Shown) {
  const { ask } = useServices();
  const { data: read } = useQuery(sourceQuery(ask, factory));
  const turn = read?.turn;
  const unknown = read === undefined ? "Asking" : "Not known";
  return (
    <SettingsSection
      title="Turn limits"
      lead={
        <>
          The factory sets them in factory.yaml, for all its stages under{" "}
          <SettingCode text="x-ofs.defaults.turn" /> and for one under its{" "}
          <SettingCode text="x-ofs.turn" />. This machine cannot override them
          yet.
        </>
      }
    >
      <Setting
        label="Cut a turn after silence"
        under={
          <>
            An agent that writes nothing for this long is stopped and the
            attempt counts as cut. <SettingCode text="stallSeconds" />.{" "}
            {turn !== undefined && setBy(turn.stallSet)}
          </>
        }
      >
        <OffSelect
          value={turn === undefined ? unknown : secondsWords(turn.stallSeconds)}
          about="How long an agent may be silent"
        />
      </Setting>
      <Setting
        label="Max turn length"
        under={
          <>
            A hard cap on a single turn, however busy the agent is.{" "}
            <SettingCode text="maxSeconds" />.{" "}
            {turn !== undefined && setBy(turn.maxSeconds !== undefined)}
          </>
        }
      >
        <OffSelect
          value={
            turn === undefined
              ? unknown
              : turn.maxSeconds === undefined
                ? "No cap"
                : secondsWords(turn.maxSeconds)
          }
          about="How long a turn may last"
        />
      </Setting>
      {turn !== undefined && turn.stages.length > 0 && (
        <SettingBlock gap="large">
          <SettingFacts
            title="Stages with limits of their own"
            facts={turn.stages.map((one) => ({
              label: stageName(one.stage),
              value: turnWords(one),
            }))}
          />
        </SettingBlock>
      )}
    </SettingsSection>
  );
}

const Schedules = ({ factory }: Shown) => (
  <SettingsSection title="Schedules">
    <Setting
      label="Automations of this factory"
      under="The runner polls them while it runs. On another machine they start off."
    >
      <ButtonLink
        size="setting"
        text="Manage"
        to={{ kind: "inside", path: placeOf(factory, "automations") }}
      />
    </Setting>
  </SettingsSection>
);

const History = () => (
  <SettingsSection title="Task history" lead="Stored in the runtime's home.">
    <Setting label="Keep tasks for">
      <OffSelect
        value="Always"
        size="small"
        about="How long a task's record is kept"
      />
    </Setting>
    <Setting
      label="Clear local history"
      under="Deletes the tasks and their logs. The repository is not touched."
    >
      <Off
        size="setting"
        text="Clear local history"
        about="deletes the tasks of this home"
      />
    </Setting>
  </SettingsSection>
);

export const MACHINE: GroupPart = {
  id: "machine",
  label: "Machine",
  sections: [
    { id: "local-machine", title: "Local machine", Body: LocalMachine },
    { id: "slots", title: "Slots", Body: Slots },
    { id: "factory-source", title: "Factory source", Body: Source },
    { id: "turn-limits", title: "Turn limits", Body: TurnLimits },
    { id: "schedules", title: "Schedules", Body: Schedules },
    { id: "task-history", title: "Task history", Body: History },
  ],
};
