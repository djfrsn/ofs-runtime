/** Integrations: plugins, the checks of the repositories, and what the page tells the reader of. */
import { Command } from "../../kit/command.tsx";
import { Off } from "../../kit/off.tsx";
import {
  OffSwitch,
  Setting,
  SettingBlock,
  SettingsSection,
  SettingValue,
} from "../../kit/settings.tsx";
import { Hint } from "../../kit/text.tsx";
import type { GroupPart, Shown } from "./parts.ts";

const NOT_BUILT = <SettingValue text="Not built yet" look="quiet" />;

const Plugins = ({ name }: Shown) => (
  <SettingsSection
    title="Plugins"
    lead="Plugins enabled on this factory and how their sync is doing. Plugins are installed per machine from a terminal."
  >
    <SettingBlock>
      <Hint
        text="Not built yet"
        detail="The server does not list the plugins of a factory."
      />
      <span>
        <Off
          size="setting"
          text="Plugins"
          about="opens the plugins of this machine"
        />
      </span>
    </SettingBlock>
    <SettingBlock label="To add a plugin to this factory, install it, then enable it">
      <Command look="quiet" command="ofs plugin install <path>" />
      <Command
        look="quiet"
        command={`ofs plugin enable <id> --factory ${name}`}
      />
    </SettingBlock>
  </SettingsSection>
);

const Ci = () => (
  <SettingsSection
    title="CI"
    lead="The status checks of each repository's target branch, for information. A failing branch does not stop new tasks."
  >
    <Setting label="Status now">{NOT_BUILT}</Setting>
  </SettingsSection>
);

const Notifications = () => (
  <SettingsSection title="Notifications" name="Notification settings">
    <Setting
      label="Show a toast when a task needs you"
      under="At the bottom of the window, when a gate opens."
    >
      <OffSwitch on about="Show a toast when a task needs you" />
    </Setting>
    <Setting
      label="Desktop notification"
      under="Also notify through the system when the window is in the background."
    >
      <OffSwitch about="Notify through the system" />
    </Setting>
  </SettingsSection>
);

export const INTEGRATIONS: GroupPart = {
  id: "integrations",
  label: "Integrations",
  sections: [
    { id: "plugins", title: "Plugins", Body: Plugins },
    { id: "ci", title: "CI", Body: Ci },
    { id: "notifications", title: "Notifications", Body: Notifications },
  ],
};
