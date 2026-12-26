/** Agents: which are set up and with what credential, the roles, messages, and agent sessions. */
import { useQuery } from "@tanstack/react-query";
import { startKey, startWord } from "../../data/start.ts";
import { titledOf } from "../../data/title.ts";
import { AgentBox, ModelWords } from "../../kit/agent-mark.tsx";
import { StartName } from "../../kit/start-mark.tsx";
import { Command } from "../../kit/command.tsx";
import { workerName } from "../../kit/stage-words.ts";
import { Link } from "../../kit/link.tsx";
import {
  CanCards,
  NOT_BUILT,
  Setting,
  SettingBadge,
  SettingBlock,
  SettingCode,
  SettingFacts,
  SettingList,
  SettingNote,
  SettingOptions,
  SettingsSection,
  SettingValue,
} from "../../kit/settings.tsx";
import { Hint } from "../../kit/text.tsx";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import type { GroupPart, Shown } from "./parts.ts";
import { type RoleData, startsQuery, type TasksData } from "./reads.ts";
import {
  agentState,
  agentWords,
  harnessWords,
  HOME,
  sinceWords,
  targetWords,
} from "./words.ts";

function SignIn({ doctor }: Shown) {
  return (
    <SettingsSection
      title="Agents and sign-in"
      lead={
        <>
          What the machine config and the environment say. Whether an agent is
          signed in is checked by <SettingCode text="ofs doctor" />, which opens
          a session with each.
        </>
      }
    >
      {doctor.config === "invalid" && (
        <Hint
          text="The machine config cannot be used"
          detail="ofs doctor says what is wrong with it."
        />
      )}
      {doctor.agents.map((agent) => {
        const state = agentState(agent);
        return (
          <Setting
            key={agent.type}
            mono
            label={agent.type}
            under={agentWords(agent)}
            before={<AgentBox adapter={agent.type} />}
          >
            <SettingValue
              text={state.text}
              {...(state.state === undefined
                ? { look: "quiet" as const }
                : { state: state.state })}
              {...(state.icon !== undefined && { icon: state.icon })}
            />
          </Setting>
        );
      })}
      <SettingBlock label="How to sign in, and whether each agent answers">
        <Command look="quiet" command="ofs doctor" />
      </SettingBlock>
      <Setting
        label="State home"
        under={
          <>
            Where the runtime keeps its state. Set{" "}
            <SettingCode text="OFS_HOME" /> to move it; a factory registered in
            one home is not known in another.
          </>
        }
      >
        <SettingValue text={HOME} />
        <SettingBadge
          text={doctor.runtime.home === "default" ? "default" : "OFS_HOME"}
        />
      </Setting>
    </SettingsSection>
  );
}

function roleFact(role: RoleData) {
  const more = [
    ...(role.escalation === undefined
      ? []
      : [
          `a high-risk review: ${role.escalation.adapter ?? role.adapter} · ${role.escalation.model}`,
        ]),
    ...(role.candidates ?? []).map(
      (candidate) => `or ${targetWords(candidate)}`,
    ),
    role.from === "config" ? "set in the machine config" : "the default",
  ];
  return {
    label: workerName(role.role),
    value: <ModelWords text={targetWords(role)} />,
    under: <ModelWords text={more.join(" · ")} />,
  };
}

function Models({ doctor }: Shown) {
  const { roles, otherRoles } = doctor;
  return (
    <SettingsSection
      title="Models by role"
      lead="The model each role runs on, for workers that do not set one themselves."
    >
      <SettingBlock>
        <SettingFacts
          facts={[
            ...roles.map(roleFact),
            ...(otherRoles === undefined
              ? []
              : [
                  {
                    label: "Every other role",
                    value: <ModelWords text={targetWords(otherRoles)} />,
                    under: "the default",
                  },
                ]),
          ]}
        />
      </SettingBlock>
      {doctor.harness !== undefined && (
        <SettingNote>
          Workers that name no agent run on {harnessWords(doctor)}.{" "}
          <SettingCode text="roles" /> in the machine config maps a role to an
          agent and a model.
        </SettingNote>
      )}
    </SettingsSection>
  );
}

const Messages = () => (
  <SettingsSection
    title="Messages to agents"
    lead="Applies to every reply you send from a task."
  >
    <SettingBlock label="When you message an agent mid-turn">
      <SettingOptions
        off={NOT_BUILT}
        legend="When you message an agent mid-turn"
        options={[
          {
            value: "wait",
            label: "After the current turn (recommended)",
            detail:
              "It gets one more turn before its stage reports. Nothing in flight is lost.",
          },
          {
            value: "interrupt",
            label: "Interrupt the turn",
            detail:
              "Cancels the running turn and sends your message at once. Work in flight may be lost.",
          },
        ]}
      />
    </SettingBlock>
  </SettingsSection>
);

/** How many of the tasks that agent sessions started are listed, the newest. */
const MOST_STARTED = 5;

function StartedSince(props: {
  readonly task: TasksData["tasks"][number];
  readonly now: string;
}) {
  const { task, now } = props;
  const start = startWord(task.startedBy);
  return (
    <>
      {start && <StartName start={start} />} · {sinceWords(task.createdAt, now)}
    </>
  );
}

/** The newest tasks an agent session, or an agent that is a delegate, started. */
function StartedByAgents({ factory }: Pick<Shown, "factory">) {
  const { ask } = useServices();
  const { data, isError } = useQuery(startsQuery(ask, factory));
  if (data === undefined)
    return (
      <Hint
        text={isError ? "The tasks could not be read" : "Reading the tasks"}
      />
    );
  const started = data.tasks
    .filter(({ startedBy }) => startKey(startedBy) === "agent")
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (started.length === 0)
    return <Hint text="No agent session has started a task here yet" />;
  return (
    <>
      <SettingList
        label="Recent tasks started by agent sessions"
        items={started.slice(0, MOST_STARTED).map((task) => ({
          name: titledOf(task).text,
          of: titledOf(task),
          to: placeOf(factory, "tasks", task.id),
          end: (
            <SettingValue
              look="quiet"
              text={<StartedSince task={task} now={data.now} />}
            />
          ),
        }))}
      />
      {started.length > MOST_STARTED && (
        <SettingNote>
          {(started.length - MOST_STARTED).toLocaleString("en-US")} older not
          listed here.{" "}
          <Link
            text="All tasks"
            to={{ kind: "inside", path: placeOf(factory, "all-tasks") }}
          />
        </SettingNote>
      )}
    </>
  );
}

const Sessions = ({ factory }: Shown) => (
  <SettingsSection
    title="Agent sessions"
    lead="Claude Code, Codex or any MCP client can hand work to this machine's factories and read their state."
  >
    <SettingBlock>
      <CanCards
        who="A session"
        can={["List factories and start tasks", "Read tasks, gates and logs"]}
        cannot={[
          "Answer a gate: you do, or a delegate the machine config declares",
          "Cancel or retry a task: you do, or a delegate given the command",
          "Register a factory or change the machine config",
        ]}
      />
    </SettingBlock>
    <SettingBlock label="Connect Claude Code" gap="large">
      <Command
        look="quiet"
        command="claude plugin marketplace add gigabrain-os/ofs-runtime"
      />
      <Command look="quiet" command="claude plugin install ofs@ofs-runtime" />
    </SettingBlock>
    <SettingBlock label="Any other MCP client">
      <Command look="quiet" command="ofs mcp" />
    </SettingBlock>
    <SettingNote>
      Runs over stdio. A gate is answered only by you, in your own terminal, or
      by a delegate you declared.
    </SettingNote>
    <SettingBlock label="Recent tasks started by agent sessions" gap="large">
      <StartedByAgents factory={factory} />
    </SettingBlock>
  </SettingsSection>
);

export const AGENTS: GroupPart = {
  id: "agents",
  label: "Agents",
  sections: [
    { id: "sign-in", title: "Agents and sign-in", Body: SignIn },
    { id: "models", title: "Models by role", Body: Models },
    { id: "messages", title: "Messages to agents", Body: Messages },
    { id: "sessions", title: "Agent sessions", Body: Sessions },
  ],
};
