/** Machine: the runner, where the factory is read from, the limits of a turn, schedules, history. */
import { Command } from "../../kit/command.tsx";
import { Off } from "../../kit/off.tsx";
import {
  OffOptions,
  OffSelect,
  OffStepper,
  OffSwitch,
  Setting,
  SettingBadge,
  SettingBlock,
  SettingCode,
  SettingFacts,
  SettingsSection,
  SettingValue,
} from "../../kit/settings.tsx";
import type { GroupPart, Shown } from "./parts.ts";
import {
  folderWords,
  HOME,
  sinceWords,
  sourceOf,
  sourceWords,
} from "./words.ts";

const NOT_SAID = <SettingValue text="Not built yet" look="quiet" />;

function LocalMachine({ doctor }: Shown) {
  const { runner, runtime, limits, now } = doctor;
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
        <Off
          size="setting"
          text={runner.alive ? "Stop runner" : "Start runner"}
          about="starts or stops the runner of this machine"
        />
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
      <Setting
        label="Parallel tasks"
        under={
          <>
            Tasks beyond this wait in the queue.{" "}
            <SettingCode text="limits.parallelRuns" /> in the machine config
            sets it.
          </>
        }
      >
        {limits === undefined ? (
          NOT_SAID
        ) : (
          <OffStepper
            value={limits.parallelRuns}
            about="How many tasks run at once"
          />
        )}
      </Setting>
      <Setting
        label="Queue tasks while offline"
        under="New tasks wait and start when the runner comes back."
      >
        <SettingValue text="Always" look="quiet" />
        <OffSwitch on about="Queue tasks while the runner is not running" />
      </Setting>
    </SettingsSection>
  );
}

function Source({ here, name, doctor }: Shown) {
  const folder = here === undefined ? undefined : folderWords(here);
  return (
    <SettingsSection
      title="Read this factory from"
      lead="Where new tasks read factory.yaml, prompts and scripts. A task keeps the definition it started with."
    >
      <SettingBlock>
        <OffOptions
          legend="Read this factory from"
          chosen={here === undefined ? undefined : sourceOf(here)}
          options={[
            {
              value: "worktree",
              label: "Working tree",
              detail:
                "The registered folder as it is now, including uncommitted edits. For trying changes to the factory.",
            },
            {
              value: "branch",
              label: "Branch",
              detail:
                "The files as committed on a branch. The checkout isn't touched. For running what's on main.",
            },
          ]}
        />
      </SettingBlock>
      <SettingBlock gap="large">
        <SettingFacts
          title="Now"
          facts={[
            {
              label: "Folder",
              value: folder?.text ?? "The machine config cannot be read",
              mono: folder?.mono ?? false,
              ...(folder?.under !== undefined && { under: folder.under }),
            },
            {
              label: "Read from",
              value: here === undefined ? "Not known" : sourceWords(here),
            },
            { label: "Commit", value: NOT_SAID },
          ]}
        />
      </SettingBlock>
      <SettingBlock label="To change it, register the folder again">
        <Command look="quiet" command="ofs register <path> --branch <name>" />
        <Command look="quiet" command="ofs register <path> --worktree" />
      </SettingBlock>
      <SettingBlock gap="large">
        <SettingFacts
          title="Registered on this machine"
          facts={doctor.factories.map((factory) => {
            const where = folderWords(factory);
            return {
              label: factory.name,
              value: where.text,
              mono: where.mono,
              under: [
                sourceWords(factory),
                ...(factory.limit === undefined
                  ? []
                  : [`at most ${factory.limit} of its tasks at once`]),
                ...(factory.name === name ? ["this factory"] : []),
              ].join(" · "),
            };
          })}
        />
      </SettingBlock>
    </SettingsSection>
  );
}

const TurnLimits = () => (
  <SettingsSection
    title="Turn limits"
    lead={
      <>
        The factory sets them under <SettingCode text="x-ofs.turn" />. This
        machine cannot override them yet.
      </>
    }
  >
    <Setting
      label="Cut a turn after silence"
      under={
        <>
          An agent that writes nothing for this long is stopped and the attempt
          counts as cut. <SettingCode text="stallSeconds" />, 30 min when the
          factory sets none.
        </>
      }
    >
      <OffSelect
        value="Factory default"
        about="How long an agent may be silent"
      />
    </Setting>
    <Setting
      label="Max turn length"
      under={
        <>
          A hard cap on a single turn, however busy the agent is.{" "}
          <SettingCode text="maxSeconds" />, none when the factory sets none.
        </>
      }
    >
      <OffSelect value="Factory default" about="How long a turn may last" />
    </Setting>
  </SettingsSection>
);

const Schedules = () => (
  <SettingsSection title="Schedules">
    <Setting
      label="Automations of this factory"
      under="The runner polls them while it runs. On another machine they start off."
    >
      <Off
        size="setting"
        text="Manage"
        about="opens the automations of this factory"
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
    { id: "factory-source", title: "Factory source", Body: Source },
    { id: "turn-limits", title: "Turn limits", Body: TurnLimits },
    { id: "schedules", title: "Schedules", Body: Schedules },
    { id: "task-history", title: "Task history", Body: History },
  ],
};
