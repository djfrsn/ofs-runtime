/**
 * The form of a new automation, as the design's board has it, and all of it off: the control room
 * writes no file. Its fields are empty, since nothing here is an automation of this factory.
 */
import { OffSwitch } from "../../kit/automation-card.tsx";
import { ButtonLink } from "../../kit/button.tsx";
import { Card } from "../../kit/card.tsx";
import { Choices } from "../../kit/choices.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Off } from "../../kit/off.tsx";
import { Panel, Panels } from "../../kit/panel.tsx";
import { Heading, Hint, Text } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { placeOf, useNarrow } from "../../shell/places.ts";

const kept = () => undefined;

const off = { disabled: true, title: "Not built yet" } as const;

const all = (labels: readonly string[]) =>
  labels.map((label) => ({ value: label, label, notBuilt: true }));

export function NewAutomation({ factory }: { readonly factory: string }) {
  const narrow = useNarrow();
  const back = placeOf(factory, "automations");
  return (
    <Stack gap="large">
      <ThingHead
        back={{ text: "Automations", to: back }}
        title="New automation"
        about="Writes an automation file into the repository. Not built yet: write the file in your editor, and the runner polls it once it validates."
      />
      <Panels split="even" narrow={narrow}>
        <Stack gap="large">
          <TextField
            label="Name"
            hint="Becomes automations/<name>/automation.md"
            {...off}
          />
          <Stack gap="small">
            <Heading level={2} look="overline" text="Trigger" />
            <Choices
              label="Trigger"
              look="segments"
              value=""
              onChange={kept}
              items={all(["Schedule", "Git hook", "Poll"])}
            />
            <Grid columns={narrow ? 1 : 3}>
              <Item>
                <TextField label="Repeat" {...off} />
              </Item>
              <Item>
                <TextField label="At" {...off} />
              </Item>
              <Item>
                <TextField label="Time zone" {...off} />
              </Item>
            </Grid>
            <Hint
              text="Only a poll is fired by the runner"
              detail="A schedule that starts a task by itself and a hook on an event from outside are not built yet."
            />
          </Stack>
          <Stack gap="small">
            <Heading level={2} look="overline" text="What it starts" />
            <Choices
              label="What it starts"
              look="segments"
              value=""
              onChange={kept}
              items={all(["A task", "A scorer pass", "A benchmark"])}
            />
          </Stack>
          <TextArea label="Request" rows={3} {...off} />
          <TextField label="Start at stage" {...off} />
          <Card look="line">
            <Row apart>
              <OffSwitch label="Activate on this machine" checked={false} />
            </Row>
          </Card>
          <Row apart>
            <span />
            <Row gap="small">
              <ButtonLink to={{ kind: "inside", path: back }} text="Cancel" />
              <Off
                text="Create automation.md"
                about="writes the automation's file"
                look="primary"
                size="full"
              />
            </Row>
          </Row>
        </Stack>
        <Stack>
          <Panel title="automations/<name>/automation.md" action="New file">
            <Hint
              text="The file is not drawn before it can be written"
              detail="Not built yet."
            />
          </Panel>
          <Text
            look="note"
            text="Until then: copy an automation of examples/poll-factory into the factory, commit it, and check that the runner sees it."
          />
          <Command command="ofs triggers" />
        </Stack>
      </Panels>
    </Stack>
  );
}
