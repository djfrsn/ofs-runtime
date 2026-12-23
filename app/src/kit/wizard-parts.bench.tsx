import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { LONG, TASKS } from "./samples.ts";
import {
  PictureCaption,
  PictureChip,
  PictureFile,
  PictureFlow,
  PictureNext,
  PictureRepos,
  PictureSidebar,
  PictureSummary,
  WizardAvatarsOff,
  WizardChecks,
  WizardFixLine,
  WizardLegend,
  WizardNote,
  WizardRow,
  WizardRows,
  WizardRowsFoot,
  WizardSearchOff,
  WizardSwitchOff,
  WizardUnder,
} from "./wizard-parts.tsx";
import {
  WizardBox,
  WizardHint,
  WizardInput,
  WizardLine,
  WizardPill,
} from "./wizard.tsx";

const PARTS_STATES: readonly BenchState[] = [
  {
    name: "Rows, with one that takes its fix",
    draw: () => (
      <WizardBox>
        <WizardSearchOff text="Search repositories" />
        <WizardRows label="Repositories">
          <WizardRow
            name="example/storefront"
            note="has a checkout on this machine"
            on
            end={<WizardPill text="checkout found" />}
          />
          <WizardRow
            name="example/checkout-api"
            note="no checkout on this machine"
            on={false}
            end={<WizardLine aria-expanded>Choose folder…</WizardLine>}
          >
            <WizardFixLine
              field={
                <WizardInput
                  mono
                  aria-label="The folder"
                  placeholder="~/code/my-app"
                />
              }
            >
              <WizardLine>Use folder</WizardLine>
            </WizardFixLine>
            <WizardHint text="A clone of the repository." />
          </WizardRow>
          <WizardRow name={LONG} note={LONG} on={false} />
        </WizardRows>
        <WizardRowsFoot>A repository is added in factory.yaml.</WizardRowsFoot>
      </WizardBox>
    ),
  },
  {
    name: "Checks",
    draw: () => (
      <WizardBox>
        <WizardChecks
          label="Checks"
          items={[
            { state: "ok", label: "Runner started", detail: "pid 4821" },
            {
              state: "warn",
              label: "A repository has no checkout",
              detail: LONG,
            },
            { state: "ok", label: LONG, detail: "git worktrees per task" },
          ]}
        />
        <WizardUnder>
          <WizardHint text="What to do about the first of them." />
        </WizardUnder>
      </WizardBox>
    ),
  },
  {
    name: "Legend",
    draw: () => (
      <WizardLegend
        items={[
          {
            icon: "stage",
            tint: "first",
            title: "Stages",
            text: "One phase of the work.",
          },
          {
            icon: "blueprint",
            tint: "second",
            title: "Groups",
            text: "A stage that holds others.",
          },
          { icon: "outside", tint: "third", title: "Transitions", text: LONG },
          {
            icon: "gate",
            tint: "fourth",
            title: "Human gates",
            text: "A task stops there.",
          },
        ]}
      />
    ),
  },
  {
    name: "What is not built: avatars, a switch, a note",
    draw: () => (
      <>
        <span id="bench-wizard-avatar">Avatar</span>
        <WizardAvatarsOff labelledBy="bench-wizard-avatar" />
        <WizardSwitchOff label="Improvement" />
        <WizardNote text="It is not switched from here yet." />
      </>
    ),
  },
  {
    name: "Picture: a file and a chip",
    draw: () => (
      <>
        <PictureFile
          icon="workers"
          name="Agents on this machine"
          tag="ofs 0.2.8"
          lines={[
            {
              name: "claude-code",
              text: "runs the workers that name no agent",
              state: "ok",
            },
            { name: "codex", text: "installed, not set up", state: "off" },
            { name: "opencode", text: LONG, state: "off" },
          ]}
          under="One signed-in agent is enough."
        />
        <PictureChip
          text="Registered on this machine"
          value="no factory yet"
          state="warn"
        />
        <PictureChip
          text="Registered on this machine"
          value="2 factories"
          state="ok"
        />
      </>
    ),
  },
  {
    name: "Picture: the sidebar and its repositories",
    draw: () => (
      <>
        <PictureCaption text="How the factory appears in the sidebar" />
        <PictureSidebar
          name="storefront"
          note="2 repositories · This machine"
        />
        <PictureRepos names={["example/storefront", LONG]} none="" />
        <PictureRepos names={[]} none="No repository has a checkout yet." />
      </>
    ),
  },
  {
    name: "Picture: a summary and what is next",
    draw: () => (
      <>
        <PictureSummary
          name="storefront"
          note="Ready on this machine"
          runner
          terms={[
            {
              term: "Repos",
              value: "example/storefront, example/checkout-api",
              mono: true,
            },
            { term: "Scorers", value: "Not built yet", off: true },
            { term: "Blueprint", value: LONG },
          ]}
        />
        <PictureSummary
          name={LONG}
          note="Not ready on this machine"
          runner={false}
          terms={[]}
        />
        <PictureNext
          title="Next: start your first task"
          text={LONG}
          to={TASKS}
        />
      </>
    ),
  },
  {
    name: "Picture: a flow",
    draw: () => (
      <PictureFlow
        label="A blueprint from Start to End"
        stages={[
          { name: "plan", gates: ["plan_approval"] },
          {
            name: "build",
            gates: [],
            group: {
              worker: "implementer",
              stages: [
                { name: "implement", gates: [] },
                { name: "review", gates: ["risky_change"] },
              ],
            },
          },
          { name: LONG, gates: [LONG] },
        ]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "wizard-parts",
    title: "Wizard: lists and pictures",
    states: PARTS_STATES,
    on: ["window"],
  },
];
