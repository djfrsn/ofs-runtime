/**
 * Integrations, Notifications: whether the system says it when a gate opens while the page is open.
 * The one setting here that is not the machine's: it is kept in this browser, and the browser asks
 * the reader before it is so.
 */
import { useState } from "react";
import {
  NOT_BUILT,
  Setting,
  SettingsSection,
  SettingSwitch,
} from "../../kit/settings.tsx";
import { type Allowed, keepNotices, noticesKept } from "../../shell/notices.ts";
import { useServices } from "../../shell/services.ts";

const NONE =
  "This browser gives this page no notifications. It does for a page on this machine (127.0.0.1) or over https.";

/** What is so, after what the switch is for. */
function standing(allowed: Allowed, kept: boolean): string {
  if (allowed === "none") return NONE;
  if (allowed === "denied")
    return "This browser does not allow them for this page. Allow them in the browser's settings for this address, then turn them on here.";
  if (kept && allowed === "default")
    return "They were on, and the browser has forgotten that it may. Turn them on again.";
  return "";
}

function Desktop() {
  const { notices, openStorage } = useServices();
  const [kept, setKept] = useState(() => noticesKept(openStorage));
  const [allowed, setAllowed] = useState(notices.allowed);
  const on = kept && allowed === "granted";
  const turn = async (wanted: boolean) => {
    const says = wanted ? await notices.ask() : notices.allowed();
    setAllowed(says);
    const next = wanted && says === "granted";
    if (keepNotices(openStorage, next)) setKept(next);
  };
  return (
    <Setting
      label="Desktop notification"
      under={`The system says it when a gate opens that waits for a person, while this page is open, also in the background. Kept in this browser. ${standing(allowed, kept)}`.trim()}
    >
      <SettingSwitch
        on={on}
        about="Notify through the system"
        off={allowed === "none" ? NONE : undefined}
        onChange={(wanted) => void turn(wanted)}
      />
    </Setting>
  );
}

export const Notifications = () => (
  <SettingsSection title="Notifications" name="Notification settings">
    <Setting
      label="Show a toast when a task needs you"
      under="At the bottom of the window, when a gate opens."
    >
      <SettingSwitch
        on
        off={NOT_BUILT}
        about="Show a toast when a task needs you"
      />
    </Setting>
    <Desktop />
  </SettingsSection>
);
