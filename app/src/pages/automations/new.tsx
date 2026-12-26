/**
 * The form of a new automation, as the design's board has it, and all of it off: the control room
 * writes no file. Its controls stand where the design has them and show what would stand in them
 * as an example, never as a value: nothing here is an automation of this factory.
 */
import {
  ActivateRow,
  FilePreview,
  FormColumns,
  FormFields,
  FormFoot,
  FormGroup,
  FormGroups,
  FormHint,
  FormMore,
  FormNote,
  FormPage,
  OffSegments,
  OffSelect,
  OffTime,
  StartCards,
} from "../../kit/automation-form.tsx";
import { ButtonLink } from "../../kit/button.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { Off } from "../../kit/off.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { useShows } from "../../shell/experimental.ts";
import { placeOf } from "../../shell/places.ts";

const off = { disabled: true, title: "Not built yet" } as const;

/** Each with the page of the feature it is of. */
const STARTS = [
  {
    icon: "tasks",
    title: "A task",
    line: "Opens a task with your request.",
    of: "tasks",
  },
  {
    icon: "metrics",
    title: "A scorer pass",
    line: "Scores sampled tasks.",
    of: "scorers",
  },
  {
    icon: "benchmarks",
    title: "A benchmark",
    line: "Runs a fixed suite.",
    of: "benchmarks",
  },
] as const;

export function NewAutomation({ factory }: { readonly factory: string }) {
  const back = placeOf(factory, "automations");
  const shows = useShows();
  return (
    <FormPage>
      <ThingHead
        back={{ text: "Automations", to: back }}
        title="New automation"
        about="Writes an automation file into the repository. Not built yet."
      />
      <FormColumns
        form={
          <>
            <FormGroups>
              <TextField
                label="Name"
                placeholder="name"
                hint="Becomes automations/<name>/automation.md"
                {...off}
              />
              <FormGroup label="Trigger">
                <OffSegments
                  label="Trigger"
                  items={["Schedule", "Git hook", "Poll"]}
                />
                <FormFields>
                  <OffSelect label="Repeat" example="Every weekday" />
                  <OffTime label="At" example="09:00" />
                  <OffSelect label="Time zone" example="This machine" />
                </FormFields>
                <FormHint text="The runner fires a schedule and a poll, and reads a schedule in UTC. A git hook is not built yet." />
              </FormGroup>
              <FormGroup label="What it starts">
                <StartCards
                  label="What it starts"
                  cards={STARTS.filter(({ of }) => shows(of))}
                />
                <FormMore>
                  <TextArea label="Request" rows={3} {...off} />
                </FormMore>
                <OffSelect
                  label="Start at stage"
                  example="triage"
                  mono
                  width="stage"
                  hint="The task starts at this stage."
                />
              </FormGroup>
              <ActivateRow
                title="Activate on this machine"
                under="Other machines that pull this file start with it off."
                checked={false}
              />
            </FormGroups>
            <FormFoot>
              <ButtonLink to={{ kind: "inside", path: back }} text="Cancel" />
              <Off
                text="Create automation.md"
                about="writes the automation's file"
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
            <FormNote text="Until then, write the file in your editor and commit it: the runner fires it once the factory validates. ofs triggers lists what it fires." />
          </>
        }
      />
    </FormPage>
  );
}
