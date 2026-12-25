/** Integrations: plugins, the checks of the repositories, and what the page tells the reader of. */
import { Setting, SettingsSection, SettingValue } from "../../kit/settings.tsx";
import { Notifications } from "./notifications.tsx";
import type { GroupPart } from "./parts.ts";
import { Plugins } from "./plugins.tsx";

const NOT_BUILT = <SettingValue text="Not built yet" look="quiet" />;

const Ci = () => (
  <SettingsSection
    title="CI"
    lead="The status checks of each repository's target branch, for information. A failing branch does not stop new tasks."
  >
    <Setting label="Status now">{NOT_BUILT}</Setting>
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
