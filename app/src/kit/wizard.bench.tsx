import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Icon } from "./icon.tsx";
import { LONG, TASKS } from "./samples.ts";
import {
  Wizard,
  WizardBody,
  WizardBox,
  WizardBoxHead,
  WizardFact,
  WizardFoot,
  WizardGo,
  WizardGoLink,
  WizardHint,
  WizardIconLink,
  WizardInput,
  WizardLabel,
  WizardLine,
  WizardOption,
  WizardOptions,
  WizardPill,
  WizardStack,
  WizardTextButton,
} from "./wizard.tsx";

const options = (long = false) => (
  <WizardOptions label="How to begin">
    <WizardOption
      icon="stage"
      tint="first"
      title="Not built"
      text={long ? LONG : "An option that cannot be chosen yet."}
      checked={false}
      notBuilt
    />
    <WizardOption
      icon="file"
      tint="second"
      title={long ? LONG : "Chosen"}
      text="The option that is chosen has the darker edge."
      checked
    />
    <WizardOption
      icon="settings"
      tint="third"
      title="Not chosen"
      text="An option that can be chosen."
      checked={false}
    />
  </WizardOptions>
);

const field = (refused: boolean) => (
  <WizardBox pad>
    <WizardStack>
      <div>
        <WizardLabel
          text="A folder"
          beside="written whole"
          htmlFor="bench-wizard-field"
        />
        <WizardInput
          id="bench-wizard-field"
          mono
          defaultValue={refused ? "~/code/elsewhere" : ""}
          placeholder="~/code/my-app"
          aria-invalid={refused}
        />
        {refused ? (
          <WizardHint
            error
            text="The files there do not validate."
            problems={["factory.yaml: a stage names no worker", LONG]}
          />
        ) : (
          <WizardHint text="From / or from ~." />
        )}
      </div>
      <WizardTextButton notBuilt>
        <Icon name="search" />
        Find it on this machine
      </WizardTextButton>
    </WizardStack>
  </WizardBox>
);

const foot = (
  <WizardFoot back={TASKS} skip={{ text: "Skip", to: TASKS }}>
    <WizardGoLink to={TASKS}>Continue</WizardGoLink>
  </WizardFoot>
);

const WIZARD_STATES: readonly BenchState[] = [
  { name: "Options", draw: () => options() },
  { name: "Options, long text", draw: () => options(true) },
  { name: "A field with its hint", draw: () => field(false) },
  { name: "A field that was refused", draw: () => field(true) },
  {
    name: "A box with its head",
    draw: () => (
      <WizardBox>
        <WizardBoxHead
          icon="folder"
          tint="first"
          title="Things of a kind"
          text="1 of 2 are there"
          end={<WizardLine>Check again</WizardLine>}
        />
        <WizardBoxHead
          top
          icon="improvement"
          tint="third"
          title={LONG}
          text={LONG}
          end={<WizardPill text="found" />}
        />
      </WizardBox>
    ),
  },
  {
    name: "A fact",
    draw: () => (
      <WizardFact
        icon="stage"
        tint="first"
        title="The blueprint of this factory"
        beside="storefront"
        text="4 stages · 10 transitions · 2 gates."
        end={<WizardIconLink to={TASKS} label="Open it" icon="outside" />}
      />
    ),
  },
  {
    name: "Buttons, at rest, off and not built",
    draw: () => (
      <WizardStack>
        <WizardGo>Continue</WizardGo>
        <WizardGo off>Continue</WizardGo>
        <WizardLine>Run again</WizardLine>
        <WizardLine notBuilt>Add all</WizardLine>
        <WizardTextButton notBuilt>Add a folder</WizardTextButton>
      </WizardStack>
    ),
  },
  { name: "The foot", draw: () => foot },
  ...(["create", "set-up", "ready", "canvas"] as const).map(
    (tone, at): BenchState => ({
      name: `A whole step, ${tone}`,
      only: "window",
      draw: () => (
        <Wizard
          step={at + 1}
          title="A step"
          lead="What the step is for, in a sentence or two."
          exit={TASKS}
          tone={tone}
          pictureLabel={`The picture of the step ${tone}`}
          picture={<WizardPill text="a picture" />}
          foot={foot}
          sample
        >
          <WizardBody>{options()}</WizardBody>
        </Wizard>
      ),
    }),
  ),
  {
    name: "A whole step, narrow",
    only: "window",
    draw: () => (
      <Wizard
        step={2}
        title="A step"
        lead="What the step is for, in a sentence or two."
        exit={TASKS}
        tone="create"
        pictureLabel="The picture of the narrow step"
        picture={<WizardPill text="a picture" tone="warn" />}
        foot={foot}
        narrow
        sample
      >
        <WizardBody gap="snug">{options()}</WizardBody>
      </Wizard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "wizard",
    title: "Wizard",
    states: WIZARD_STATES,
    on: ["window"],
  },
];
