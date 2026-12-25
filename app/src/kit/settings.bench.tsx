import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Choices } from "./choices.tsx";
import { Off } from "./off.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  CanCards,
  NOT_BUILT,
  OffSelect,
  Setting,
  SettingBadge,
  SettingBlock,
  SettingCode,
  SettingFacts,
  SettingList,
  SettingNote,
  SettingOptions,
  Settings,
  SettingsSection,
  SettingStepper,
  SettingSwitch,
  SettingValue,
} from "./settings.tsx";
import { Tabs } from "./tabs.tsx";
import { ThingHead } from "./thing-head.tsx";

const NAV = [
  { label: "Local machine", to: "/storefront/settings/machine/local-machine" },
  { label: "Task history", to: "/storefront/settings/machine/task-history" },
];

const OPTIONS = [
  {
    value: "worktree",
    label: "Working tree",
    detail: "The registered folder as it is now.",
  },
  {
    value: "branch",
    label: "Branch",
    detail: "The files as committed on a branch.",
  },
];

/** The controls as they are worked. */
const Controls = ({ surface }: { readonly surface: string }) => (
  <>
    <Setting label="Parallel tasks">
      <SettingStepper
        value={2}
        about={`Tasks at once, ${surface}`}
        least="At least one"
        onChange={() => {}}
      />
    </Setting>
    <Setting label="At the least">
      <SettingStepper
        value={1}
        about={`At the least, ${surface}`}
        least="At least one"
        onChange={() => {}}
      />
    </Setting>
    <Setting label="Desktop notification">
      <SettingSwitch on about={`Notify, ${surface}`} />
      <SettingSwitch on={false} about={`Notify, not on, ${surface}`} />
    </Setting>
    <SettingOptions
      legend={`Read this factory from, ${surface}`}
      chosen="worktree"
      options={OPTIONS}
    />
  </>
);

const STATES: readonly BenchState[] = [
  {
    name: "Sections and the way to each",
    draw: (surface) => (
      <Settings navTitle={`In Machine on ${surface}`} nav={NAV}>
        <SettingsSection
          title={`Local machine on ${surface}`}
          lead="The runner of this machine runs every task."
        >
          <Setting label="Local runner" under="Started 3h ago">
            <SettingValue look="strong" dot text="Online · pid 48213" />
            <Off text="Stop runner" about={`stops the runner, ${surface}`} />
          </Setting>
          <Setting label="Data directory" under="Task history and logs.">
            <SettingValue text="The runtime's home" />
            <SettingBadge text="default" />
          </Setting>
        </SettingsSection>
        <SettingsSection title={`Task history on ${surface}`}>
          <Setting label="Keep tasks for">
            <OffSelect
              value="Always"
              size="small"
              about={`How long a record is kept, ${surface}`}
            />
          </Setting>
        </SettingsSection>
      </Settings>
    ),
  },
  {
    name: "One section alone, its way marked",
    draw: (surface) => (
      <Settings
        navTitle={`In App on ${surface}`}
        under="tabs"
        nav={NAV.map((item, at) => ({ ...item, current: at === 0 }))}
      >
        <SettingsSection title={`Appearance on ${surface}`}>
          <Setting label="Colour mode" under="Always light." />
        </SettingsSection>
      </Settings>
    ),
  },
  {
    name: "Values and their states",
    draw: () => (
      <>
        <Setting mono label="claude-code" under="Credential: its own sign-in.">
          <SettingValue text="Set up" state="ok" icon="check" />
        </Setting>
        <Setting mono label="codex" under="An API key billed by use.">
          <SettingValue text="Reports no cost" state="warn" icon="warning" />
        </Setting>
        <Setting mono label="opencode">
          <SettingValue text="Program not found" state="fail" icon="close" />
        </Setting>
        <Setting label="Local runner">
          <SettingValue look="strong" dot={false} text="Not running" />
        </Setting>
        <Setting label="Commit">
          <SettingValue text="Not built yet" look="quiet" />
        </Setting>
        <Setting label="Home">
          <SettingValue text="storefront/factory" look="mono" />
        </Setting>
      </>
    ),
  },
  {
    name: "Controls",
    draw: (surface) => <Controls surface={surface} />,
  },
  {
    name: "Controls, hover",
    force: "hover",
    draw: (surface) => <Controls surface={`hover, ${surface}`} />,
  },
  {
    name: "Controls, focus",
    force: "focus",
    draw: (surface) => <Controls surface={`focus, ${surface}`} />,
  },
  {
    name: "Controls that are off",
    draw: (surface) => (
      <>
        <Setting label="Parallel tasks">
          <SettingStepper
            value={2}
            about={`Tasks at once, off, ${surface}`}
            least="At least one"
            off="Only a person changes a setting."
            onChange={() => {}}
          />
        </Setting>
        <Setting label="Queue tasks while offline">
          <SettingSwitch
            on
            off={NOT_BUILT}
            about={`Queue while offline, ${surface}`}
          />
        </Setting>
        <Setting label="Desktop notification">
          <SettingSwitch
            on={false}
            off={NOT_BUILT}
            about={`Notify, ${surface}`}
          />
        </Setting>
        <Setting label="Cut a turn after silence">
          <OffSelect
            value="30 min"
            about={`How long an agent may be silent, ${surface}`}
          />
        </Setting>
        <SettingOptions
          legend={`Messages, off, ${surface}`}
          off={NOT_BUILT}
          options={OPTIONS}
        />
      </>
    ),
  },
  {
    name: "Controls that are off, focus",
    force: "focus",
    draw: (surface) => (
      <Setting label="Queue tasks while offline">
        <SettingSwitch
          on
          off={NOT_BUILT}
          about={`Queue while offline, focus, ${surface}`}
        />
        <OffSelect value="30 min" about={`Silence, focus, ${surface}`} />
      </Setting>
    ),
  },
  {
    name: "Facts",
    draw: () => (
      <SettingFacts
        title="Now"
        facts={[
          {
            label: "Folder",
            value: "storefront/factory",
            mono: true,
            under: "In the runtime's home",
          },
          { label: "Read from", value: "Working tree" },
        ]}
      />
    ),
  },
  {
    name: "Facts, about",
    draw: () => (
      <SettingFacts
        look="about"
        facts={[
          { label: "App", value: "0.2.5" },
          { label: "Runtime", value: "ofs 0.2.5", mono: true },
        ]}
      />
    ),
  },
  {
    name: "A block, a list, a note",
    draw: (surface) => (
      <>
        <SettingBlock label="Delegates this machine declares">
          <SettingList
            label={`Delegates, ${surface}`}
            items={[
              {
                name: "release-desk-bot",
                end: <SettingValue text="answers ship" look="quiet" />,
              },
              {
                name: "A task with a page of its own",
                to: "/storefront/tasks/t-1",
                end: <SettingValue text="3h ago" look="quiet" />,
              },
              {
                name: "night-desk-bot",
                end: <SettingValue text="accepts changed files" look="quiet" />,
              },
            ]}
          />
        </SettingBlock>
        <SettingNote>
          <SettingCode text="delegates" /> in the machine config names each.
        </SettingNote>
      </>
    ),
  },
  {
    name: "Can and cannot",
    draw: (surface) => (
      <CanCards
        who={`A session on ${surface}`}
        can={["Start tasks", "Read tasks, gates and logs"]}
        cannot={["Answer a gate", "Cancel or retry a task"]}
      />
    ),
  },
  {
    name: "Other parts, as a page of settings has them",
    draw: (surface) => (
      <>
        <ThingHead
          title={`Factory settings on ${surface}`}
          about="Settings for storefront."
          aboutLook="line"
        />
        <Tabs
          label={`Groups of settings, ${surface}`}
          look="page"
          of="thing"
          line="page"
          value="machine"
          onChange={() => {}}
          items={[
            { value: "machine", label: "Machine", content: null },
            { value: "agents", label: "Agents", content: null },
          ]}
        />
        <Setting label="Colour mode" under="Always light.">
          <Choices
            label={`Colour mode, ${surface}`}
            look="segments"
            size="tall"
            value="light"
            onChange={() => {}}
            items={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </Setting>
        <Setting label="Blueprint tour">
          <Off
            size="setting"
            text="Replay blueprint tour"
            about={`replays the tour, ${surface}`}
          />
        </Setting>
      </>
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <Settings
        navTitle={`In ${UNBROKEN} on ${surface}`}
        nav={[{ label: UNBROKEN, to: "/storefront/settings/machine/long" }]}
      >
        <SettingsSection title={`${UNBROKEN} on ${surface}`} lead={LONG}>
          <Setting mono label={UNBROKEN} under={LONG}>
            <SettingValue text={UNBROKEN} look="mono" />
            <SettingBadge text="OFS_HOME" />
          </Setting>
          <SettingBlock label={LONG}>
            <SettingOptions
              legend={`${UNBROKEN}, ${surface}`}
              chosen="one"
              options={[
                { value: "one", label: UNBROKEN, detail: LONG },
                { value: "two", label: LONG, detail: UNBROKEN },
              ]}
            />
            <SettingFacts
              title={LONG}
              facts={[
                { label: UNBROKEN, value: UNBROKEN, mono: true, under: LONG },
              ]}
            />
            <SettingList
              label={`Long, ${surface}`}
              items={[
                {
                  name: UNBROKEN,
                  to: "/storefront/tasks/long",
                  end: <SettingValue text={LONG} look="quiet" />,
                },
                {
                  name: UNBROKEN,
                  end: <SettingValue text={LONG} look="quiet" />,
                },
              ]}
            />
            <CanCards
              who={`${UNBROKEN} ${surface}`}
              can={[UNBROKEN]}
              cannot={[LONG]}
            />
          </SettingBlock>
          <Setting label="Silence">
            <OffSelect value={LONG} about={`Long, ${surface}`} />
          </Setting>
        </SettingsSection>
      </Settings>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "settings-parts", title: "Settings", states: STATES },
];
