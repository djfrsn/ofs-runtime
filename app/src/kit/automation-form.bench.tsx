import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  ActivateRow,
  FilePreview,
  FormColumns,
  FormFields,
  FormFoot,
  FormGroup,
  FormGroups,
  FormNote,
  OffSegments,
  OffSelect,
  OffTime,
  PickCards,
  StartCards,
} from "./automation-form.tsx";
import { Off } from "./off.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const STARTS = [
  { icon: "tasks", title: "A task", line: "Opens a task with your request." },
  { icon: "metrics", title: "A scorer pass", line: "Scores sampled tasks." },
  { icon: "benchmarks", title: "A benchmark", line: "Runs a fixed suite." },
] as const;

const STATES: readonly BenchState[] = [
  {
    name: "A choice of three, off",
    draw: () => (
      <FormGroup label="Trigger">
        <OffSegments label="Trigger" items={["Schedule", "Git hook", "Poll"]} />
      </FormGroup>
    ),
  },
  {
    name: "Fields that cannot be set",
    draw: () => (
      <FormGroups>
        <FormFields>
          <OffSelect label="Repeat" example="Every weekday" />
          <OffTime label="At" example="09:00" />
          <OffSelect label="Time zone" example="This machine" />
        </FormFields>
      </FormGroups>
    ),
  },
  {
    name: "What it starts, as cards",
    draw: () => <StartCards label="What it starts" cards={STARTS} />,
  },
  {
    name: "A switch at a row's end",
    draw: () => (
      <ActivateRow
        title="Activate on this machine"
        under="Other machines that pull this file start with it off."
        checked={false}
      />
    ),
  },
  {
    name: "Cards to choose from, one not built",
    draw: () => (
      <PickCards
        label="What it starts"
        value="fix"
        onPick={() => undefined}
        cards={[
          {
            value: "proposal",
            icon: "improvement",
            title: "A proposal",
            line: "Suggests one change.",
            off: "Only for problems in the log",
          },
          {
            value: "fix",
            icon: "tasks",
            title: "A fix task",
            line: "Starts work right away.",
          },
          {
            value: "none",
            icon: "code",
            title: "A command",
            line: "Runs your own script.",
          },
        ]}
      />
    ),
  },
  {
    name: "A switch at a row's end that works",
    draw: () => (
      <ActivateRow
        title="Turn on now"
        under="Runs from its next time."
        checked
        onChange={() => undefined}
      />
    ),
  },
  {
    name: "The form beside its file",
    draw: () => (
      <FormColumns
        form={
          <>
            <FormGroups>
              <OffSelect
                label="Start at stage"
                example="triage"
                mono
                width="stage"
                hint="The task starts at this stage."
              />
            </FormGroups>
            <FormFoot>
              <Off
                text="Create automation.md"
                about="writes the file"
                look="primary"
                size="full"
              />
            </FormFoot>
          </>
        }
        aside={
          <>
            <FilePreview
              file="automations/<name>/automation.md"
              state="New file"
            >
              The file is drawn here once the control room can write it.
            </FilePreview>
            <FormNote text="Until then, write the file in your editor." />
          </>
        }
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <>
        <OffSelect label={LONG} example={UNBROKEN} hint={LONG} />
        <FilePreview
          file={`automations/${UNBROKEN}/automation.md`}
          state="New file"
        >
          {LONG}
        </FilePreview>
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "automation-form",
    title: "The form of a new automation",
    states: STATES,
    on: ["window"],
  },
];
