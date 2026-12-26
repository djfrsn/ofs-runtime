/**
 * App: how the control room looks, its tour, whether it shows the experimental features, and what
 * it is. The theme, the mode and that switch are kept in this browser and sent to no server.
 */
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { Choices } from "../../kit/choices.tsx";
import { Command } from "../../kit/command.tsx";
import { Content } from "../../kit/data-state.tsx";
import { Off } from "../../kit/off.tsx";
import {
  Setting,
  SettingBlock,
  SettingFacts,
  SettingNote,
  SettingsSection,
  SettingSwitch,
  SettingValue,
} from "../../kit/settings.tsx";
import { type ThemeCard, ThemeCards } from "../../kit/theme-cards.tsx";
import {
  EXPERIMENTAL,
  switchExperimental,
  useExperimentalOn,
} from "../../shell/experimental.ts";
import { nameOfPage } from "../../shell/navigation.ts";
import { useServices } from "../../shell/services.ts";
import {
  chooseMode,
  MODES,
  type Mode,
  rememberedMode,
} from "../../theme/mode.ts";
import {
  BUILT_IN_THEMES,
  chooseTheme,
  rememberedTheme,
  type ServedThemes,
  THEME_IDS,
  themeToShow,
} from "../../theme/theme.ts";
import type { GroupPart, Shown } from "./parts.ts";
import { themesQuery } from "./reads.ts";
import { runnerWords } from "./words.ts";

const DARK = "(prefers-color-scheme: dark)";

/** A browser without the question is taken to be in light. */
const system = () =>
  "matchMedia" in window ? window.matchMedia(DARK) : undefined;

function followSystem(changed: () => void) {
  const query = system();
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
}

const systemIsDark = () => system()?.matches ?? false;

const MODE_LABELS = {
  system: "System",
  light: "Light",
  dark: "Dark",
} satisfies Record<Mode, string>;

function modeWords(mode: Mode, dark: boolean): string {
  if (mode === "system")
    return `Follows the system. ${dark ? "Dark" : "Light"} right now.`;
  return mode === "light" ? "Always light." : "Always dark.";
}

const NO_FILE = "The server was started without a theme file";

function cardsOf(served: ServedThemes): ThemeCard[] {
  return [
    ...BUILT_IN_THEMES.map(({ id, name, note }) => ({
      id,
      name,
      note,
      preview: id === "default" ? ("own" as const) : { theme: id },
    })),
    served.custom === undefined
      ? {
          id: "custom",
          name: "Custom",
          note: "A file of your own colours",
          preview: { file: "theme.css" },
          off: NO_FILE,
        }
      : {
          id: "custom",
          name: served.custom,
          note: "Your file. Read again when the page is loaded",
          preview: { file: "theme.css" },
        },
  ];
}

const OWN_ONLY: ServedThemes = { custom: undefined, default: "default" };

function Appearance() {
  const { ask, openStorage } = useServices();
  // Until the server has said which themes it has, the cards hold their place and are not drawn:
  // which is chosen, and whether there is a file of the person's, is not known yet.
  const { data: known } = useQuery(themesQuery(ask));
  const served = known ?? OWN_ONLY;
  const dark = useSyncExternalStore(followSystem, systemIsDark);
  // What is chosen is in the browser's storage; drawing again after a choice reads it anew.
  useSyncExternalStore(followChoice, choiceCount);
  const mode = rememberedMode(openStorage);
  const theme = themeToShow(served, rememberedTheme(openStorage));
  const root = document.documentElement;
  return (
    <SettingsSection
      title="Appearance"
      lead="How this app looks, for every factory. Kept in this browser."
    >
      <SettingBlock label="Colour theme">
        <Content
          state={
            known === undefined
              ? { kind: "loading", label: "Loading the themes" }
              : { kind: "ready" }
          }
        >
          <ThemeCards
            label="Colour theme"
            cards={cardsOf(served)}
            value={theme}
            onChange={(id) => {
              const chosen = THEME_IDS.find((one) => one === id);
              if (chosen === undefined) return;
              chooseTheme(root, chosen, openStorage);
              choiceMade();
            }}
          />
        </Content>
      </SettingBlock>
      <SettingNote>
        A theme sets colours only. Type, spacing, corners and layout stay the
        same in every theme.
      </SettingNote>
      {known !== undefined && served.custom === undefined && (
        <SettingBlock label="Your own colours: start the control room with a file of them">
          <Command look="quiet" command="ofs ui --theme <file.css>" />
        </SettingBlock>
      )}
      <Setting label="Colour mode" under={modeWords(mode, dark)}>
        <Choices
          label="Colour mode"
          look="segments"
          size="tall"
          items={MODES.map((value) => ({ value, label: MODE_LABELS[value] }))}
          value={mode}
          onChange={(value) => {
            const chosen = MODES.find((one) => one === value);
            if (chosen === undefined) return;
            chooseMode(root, chosen, openStorage);
            choiceMade();
          }}
        />
      </Setting>
    </SettingsSection>
  );
}

/** A choice is kept in storage, which tells nobody: who draws it asks to be told here. */
const listeners = new Set<() => void>();
let choices = 0;

function followChoice(changed: () => void) {
  listeners.add(changed);
  return () => listeners.delete(changed);
}

const choiceCount = () => choices;

function choiceMade() {
  choices += 1;
  for (const listener of listeners) listener();
}

const Tour = () => (
  <SettingsSection title="Tour">
    <Setting
      label="Blueprint tour"
      under="Five steps over the blueprint canvas."
    >
      <Off
        size="setting"
        text="Replay blueprint tour"
        about="shows the tour of the Blueprint page again"
      />
    </Setting>
  </SettingsSection>
);

const LIST = new Intl.ListFormat("en-GB");

/** `Scorers, benchmarks and self-improvement`: the features of the one list of them. */
const FEATURES = LIST.format(
  EXPERIMENTAL.map((page, at) =>
    at === 0 ? nameOfPage(page) : nameOfPage(page).toLowerCase(),
  ),
);

function Experimental() {
  const { openStorage } = useServices();
  const on = useExperimentalOn();
  return (
    <SettingsSection title="Experimental">
      <Setting label={FEATURES}>
        <SettingSwitch
          on={on}
          about={FEATURES}
          onChange={(wanted) => switchExperimental(openStorage, wanted)}
        />
      </Setting>
    </SettingsSection>
  );
}

const NOT_SAID = <SettingValue text="The server does not say" look="quiet" />;

function About({ doctor }: Shown) {
  const version = `ofs ${doctor.runtime.version}`;
  return (
    <SettingsSection title="About">
      <SettingFacts
        look="about"
        facts={[
          { label: "App", value: doctor.runtime.version },
          { label: "Runtime", value: version, mono: true },
          { label: "Spec", value: NOT_SAID },
          { label: "Runner", value: runnerWords(doctor), mono: true },
        ]}
      />
      <SettingBlock>
        <span>
          <Off
            size="setting"
            text="Check for updates"
            look="ghost"
            about="looks for a newer version of the runtime"
          />
        </span>
      </SettingBlock>
    </SettingsSection>
  );
}

export const APP: GroupPart = {
  id: "app",
  label: "App",
  sections: [
    { id: "appearance", title: "Appearance", Body: Appearance },
    { id: "tour", title: "Tour", Body: Tour },
    { id: "experimental", title: "Experimental", Body: Experimental },
    { id: "about", title: "About", Body: About },
  ],
};
