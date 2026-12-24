/** Agents: which are set up and with what credential, the roles, messages, and agent sessions. */
import { AgentBox } from "../../kit/agent-mark.tsx";
import { Command } from "../../kit/command.tsx";
import {
  CanCards,
  OffOptions,
  Setting,
  SettingBadge,
  SettingBlock,
  SettingCode,
  SettingFacts,
  SettingNote,
  SettingsSection,
  SettingValue,
} from "../../kit/settings.tsx";
import { Hint } from "../../kit/text.tsx";
import type { GroupPart, Shown } from "./parts.ts";
import type { RoleData } from "./reads.ts";
import {
  agentState,
  agentWords,
  harnessWords,
  HOME,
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
    label: role.role,
    value: targetWords(role),
    under: more.join(" · "),
  };
}

function Models({ doctor }: Shown) {
  const { roles, otherRoles } = doctor;
  return (
    <SettingsSection
      title="Default model config"
      lead="Used by workers that do not set a model themselves."
    >
      <SettingBlock>
        <OffOptions
          legend="Default model config"
          options={[
            {
              value: "quality",
              label: "Higher-quality outputs",
              detail: "Less speed and cost-efficiency",
            },
            {
              value: "cost",
              label: "More cost-efficient",
              detail: "Lower output quality",
            },
          ]}
        />
      </SettingBlock>
      <SettingBlock gap="large">
        <SettingFacts
          title="Each role runs on"
          facts={[
            ...roles.map(roleFact),
            ...(otherRoles === undefined
              ? []
              : [
                  {
                    label: "every other role",
                    value: targetWords(otherRoles),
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
      <OffOptions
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

const Sessions = () => (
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
      <Hint
        text="Not built yet"
        detail="The server does not list the tasks by who started them."
      />
    </SettingBlock>
  </SettingsSection>
);

export const AGENTS: GroupPart = {
  id: "agents",
  label: "Agents",
  sections: [
    { id: "sign-in", title: "Agents and sign-in", Body: SignIn },
    { id: "models", title: "Default model config", Body: Models },
    { id: "messages", title: "Messages to agents", Body: Messages },
    { id: "sessions", title: "Agent sessions", Body: Sessions },
  ],
};
