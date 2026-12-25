/**
 * A new scorer, at `/<factory>/scorers/new`, as the design's board `ScorerNew` has it: the form on
 * one side, and on the other the file it writes, what the runtime says of the factory with it, and
 * the way to publish it. The draft is kept in this browser. Publishing is the runtime's: one commit
 * of the one file on a branch of its own, pushed, with a pull request; it never merges and never
 * touches the person's working copy (docs/ui.md, "A factory file drafted on the page").
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Section } from "../../kit/card.tsx";
import { Checkbox, RadioGroup } from "../../kit/choice.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { CodeView } from "../../kit/file-view.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Notice } from "../../kit/notice.tsx";
import { Off } from "../../kit/off.tsx";
import { Badge } from "../../kit/pill.tsx";
import { Text } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { WithAside } from "../../kit/with-aside.tsx";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import {
  BLANK,
  errorsOf,
  type FieldErrors,
  type FormData,
  keepDraft,
  keptDraft,
  previewOf,
  RATES,
  stagesQuery,
} from "./draft.ts";
import { Publish } from "./new-publish.tsx";
import { stageName } from "../../kit/stage-words.ts";

/** The part of the address that opens this form; no scorer can have it as its name. */
export const NEW = "new";

const ABOUT =
  "A scorer is a rubric a judge uses to grade a sample of tasks. This drafts a new scorer.md; the runtime publishes it as a pull request on the factory's repository.";

/** The most labels the form takes. */
const MOST_LABELS = 12;

type Change = (next: Partial<FormData>) => void;

interface FormProps {
  readonly form: FormData;
  readonly errors: FieldErrors;
  readonly change: Change;
}

function Fields({ form, errors, change }: FormProps) {
  return (
    <Section title="The scorer" level={2} look="thing">
      <Stack>
        <TextField
          label="Name"
          hint={`Lower case, with hyphens. Creates ${previewOf(form).path}`}
          error={errors["slug"]}
          value={form.slug}
          spellCheck={false}
          onChange={(event) => change({ slug: event.target.value })}
        />
        <TextField
          label="Description"
          hint="Shown on the Scorers page."
          value={form.description}
          onChange={(event) => change({ description: event.target.value })}
        />
        <TextArea
          label="What it grades"
          hint="The judge reads this rubric and what the task did, then picks a label."
          error={errors["rubric"]}
          rows={6}
          value={form.rubric}
          onChange={(event) => change({ rubric: event.target.value })}
        />
      </Stack>
    </Section>
  );
}

function Labels({ form, errors, change }: FormProps) {
  const { labels } = form;
  const set = (id: string, next: Partial<FormData["labels"][number]>) =>
    change({
      labels: labels.map((one) => (one.id === id ? { ...one, ...next } : one)),
    });
  return (
    <Section title="Labels" level={2} look="thing">
      <Stack>
        {labels.map((label, at) => (
          <Row key={label.id} gap="small">
            <Item size="fill">
              <TextField
                label={`Label ${at + 1}`}
                error={errors[`label-${label.id}`]}
                value={label.value}
                spellCheck={false}
                onChange={(event) =>
                  set(label.id, { value: event.target.value })
                }
              />
            </Item>
            <Item size="small">
              <TextField
                label={`Score ${at + 1}`}
                error={errors[`score-${label.id}`]}
                inputMode="decimal"
                value={label.score}
                onChange={(event) =>
                  set(label.id, { score: event.target.value })
                }
              />
            </Item>
            <Button
              look="ghost"
              size="small"
              disabled={labels.length <= 2}
              onClick={() =>
                change({ labels: labels.filter((one) => one !== label) })
              }
            >
              Remove
              <span className="kit-spoken"> label {at + 1}</span>
            </Button>
          </Row>
        ))}
        <Row>
          <Button
            size="small"
            disabled={labels.length >= MOST_LABELS}
            onClick={() =>
              change({
                labels: [
                  ...labels,
                  { id: String(Date.now()), value: "", score: "0" },
                ],
              })
            }
          >
            <Icon name="add" />
            Add label
          </Button>
        </Row>
        <TextField
          label="Passing score"
          hint="A task passes when its score is at or above the passing score."
          error={errors["passingScore"]}
          inputMode="decimal"
          value={form.passingScore}
          onChange={(event) => change({ passingScore: event.target.value })}
        />
      </Stack>
    </Section>
  );
}

function Applies(
  props: FormProps & { readonly stages: readonly string[] | undefined },
) {
  const { form, change, stages } = props;
  const toggle = (stage: string) =>
    change({
      stages: form.stages.includes(stage)
        ? form.stages.filter((one) => one !== stage)
        : [...form.stages, stage],
    });
  return (
    <Section title="Where it applies" level={2} look="thing">
      <Stack>
        <RadioGroup
          legend="Sampling rate"
          options={RATES}
          value={form.samplingRate}
          onChange={(samplingRate) => change({ samplingRate })}
        />
        <Text
          look="note"
          text="No estimate of what this costs a month: the runtime keeps no pace of tasks to reckon one from."
        />
        <div role="group" aria-label="Stages it applies to">
          <Stack gap="small">
            <Text text="Stages it applies to" />
            {stages === undefined || stages.length === 0 ? (
              <Text
                look="note"
                text={
                  stages === undefined
                    ? "Reading the blueprint's stages."
                    : "The factory's blueprint gives no stage to pick."
                }
              />
            ) : (
              stages.map((stage) => (
                <Checkbox
                  key={stage}
                  label={stageName(stage)}
                  title={stage}
                  checked={form.stages.includes(stage)}
                  onChange={() => toggle(stage)}
                />
              ))
            )}
            <Text
              look="note"
              text="The judge grades the work of each stage picked. With none picked it grades the task as a whole."
            />
          </Stack>
        </div>
        <TextField
          label="Judge's model"
          hint="Empty: the model the factory gives its scorers."
          value={form.model}
          spellCheck={false}
          onChange={(event) => change({ model: event.target.value })}
        />
        <Notice text="New scorers start unvalidated. Label its tasks to validate it; until then its scores show on the Scorers page as a judge's alone." />
      </Stack>
    </Section>
  );
}

/** The file, as a file that is not there yet: every line of it is new. */
function Preview({ form }: { readonly form: FormData }) {
  const { path, text } = previewOf(form);
  return (
    <Section
      title={path}
      name="The file it writes"
      level={2}
      look="thing"
      beside={<Badge text="New file" />}
      foot="The file follows your choices. Nothing is written until you publish."
      footLook="sentence"
    >
      <CodeView label={path} text={text} kind="markdown" />
    </Section>
  );
}

export function NewScorer({ factory }: { readonly factory: string }) {
  const { ask, openStorage } = useServices();
  const [form, setForm] = useState(() => keptDraft(openStorage, factory));
  const [version, setVersion] = useState(0);
  const stages = useQuery(stagesQuery(ask, factory)).data;
  const change: Change = (next) => {
    const changed = { ...form, ...next };
    setForm(changed);
    setVersion(version + 1);
    keepDraft(openStorage, factory, changed);
  };
  // A field says what is wrong with it once something is typed anywhere.
  const errors = form === BLANK ? {} : errorsOf(form);
  const back = placeOf(factory, "scorers");
  const all = { form, errors, change };
  return (
    <Stack gap="large">
      <ThingHead
        back={{ text: "Scorers", to: back }}
        title="New scorer"
        about={ABOUT}
        action={
          <Row gap="small">
            <Button
              look="ghost"
              disabled={form === BLANK}
              onClick={() => {
                setForm(BLANK);
                setVersion(version + 1);
                keepDraft(openStorage, factory, BLANK);
              }}
            >
              Clear the draft
            </Button>
            <Off
              text="Open in editor"
              about="opens the scorer's file once it is written"
              size="full"
              icon="outside"
            />
          </Row>
        }
      />
      <WithAside
        label="The file and its validation"
        aside={
          <>
            <Preview form={form} />
            <Publish
              key={version}
              factory={factory}
              form={form}
              version={version}
              // The draft is on a branch now: the browser keeps it no longer.
              onPublished={() => keepDraft(openStorage, factory, BLANK)}
            />
            <Section title="Other files of a factory" level={2} look="thing">
              <Stack gap="small">
                <Text
                  look="note"
                  text="A scorer is the one kind of file that is drafted here."
                />
                <Row gap="small">
                  <Off
                    text="New automation"
                    about="drafts an automation's file"
                    icon="add"
                  />
                  <Off
                    text="New worker"
                    about="drafts a worker's file"
                    icon="add"
                  />
                </Row>
              </Stack>
            </Section>
          </>
        }
      >
        <Fields {...all} />
        <Labels {...all} />
        <Applies {...all} stages={stages} />
        <Row>
          <Link text="Cancel" to={{ kind: "inside", path: back }} />
        </Row>
      </WithAside>
    </Stack>
  );
}
