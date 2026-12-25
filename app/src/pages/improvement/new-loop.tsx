/**
 * A new self-improvement loop, at `/<factory>/improvement/new`, as the design's board `LoopNew` has
 * it: the form, and beside it the automation's file as it will be written. Creating it writes that
 * one file in the factory's folder and commits nothing; the server checks it first, and what it
 * refuses is said at the field it is about.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  AUTOMATION_CREATE_PATH,
  type AutomationCreateBody,
  AutomationCreated,
  loopErrors,
  type LoopProblem,
} from "../../../../src/app/act-automation-file.ts";
import {
  FilePreview,
  FormColumns,
  FormFoot,
  FormGroups,
  FormNote,
  FormPage,
} from "../../kit/automation-form.tsx";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { CodeView } from "../../kit/file-view.tsx";
import { Notice } from "../../kit/notice.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { placeOf, useGo } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import {
  refusedWords,
  useFileAct,
  useWhyOff,
} from "../automations/file-acts.ts";
import { LoopFields } from "./loop-fields.tsx";
import {
  BLANK,
  draftOf,
  type LoopChoices,
  type LoopErrors,
  loopFormQuery,
  previewOf,
} from "./loop-form.ts";

const NONE: readonly LoopProblem[] = [];

/** What the server refused, each at its field; the first of two at one. */
function atFields(problems: readonly LoopProblem[]): LoopErrors {
  const errors: LoopErrors = {};
  for (const { field, message } of problems)
    if (field !== undefined) errors[field] ??= message;
  return errors;
}

function Form(props: {
  readonly factory: string;
  readonly choices: LoopChoices;
}) {
  const { factory, choices } = props;
  const [form, setForm] = useState(BLANK);
  // A field says what is wrong with it once the person has asked for the loop.
  const [asked, setAsked] = useState(false);
  const [refused, setRefused] = useState(NONE);
  const go = useGo();
  const why = useWhyOff("makes a loop");
  const act = useFileAct<AutomationCreateBody, AutomationCreated>(
    factory,
    AUTOMATION_CREATE_PATH,
    AutomationCreated,
  );
  const draft = draftOf(form, choices);
  const wrong = loopErrors(draft);
  const { path, text } = previewOf(form, choices);
  const off = why ?? choices.problem;
  const create = () => {
    if (off !== undefined || act.isPending) return;
    setAsked(true);
    if (Object.keys(wrong).length > 0) return;
    act.mutate(
      { factory, loop: draft },
      {
        onSuccess: (answer) => {
          if (answer.written) go(factory, "automations", answer.automation);
          else setRefused(answer.problems);
        },
      },
    );
  };
  const whole = refused.filter(({ field }) => field === undefined);
  return (
    <FormColumns
      form={
        <>
          <FormGroups>
            <LoopFields
              form={form}
              choices={choices}
              errors={{ ...atFields(refused), ...(asked && wrong) }}
              change={(next) => {
                setForm({ ...form, ...next });
                // What was refused was another file.
                setRefused(NONE);
                act.reset();
              }}
            />
            {off !== undefined && <Notice text={off} />}
            {whole.map(({ message }) => (
              <Notice key={message} text={message} />
            ))}
            {act.error !== null && <Notice text={refusedWords(act.error)} />}
          </FormGroups>
          <FormFoot>
            <ButtonLink
              to={{ kind: "inside", path: placeOf(factory, "improvement") }}
              text="Cancel"
            />
            <Button
              look="primary"
              aria-disabled={off !== undefined || undefined}
              loading={act.isPending}
              loadingLabel="Creating"
              onClick={create}
            >
              Create loop
            </Button>
          </FormFoot>
        </>
      }
      aside={
        <>
          <FilePreview file={path} state="New file">
            <CodeView
              label="The file it writes"
              text={text}
              kind="markdown"
              wrap
            />
          </FilePreview>
          <FormNote text="Creates the file in the factory's folder, then opens the automation. Commit the file to keep the loop with the factory." />
        </>
      }
    />
  );
}

export function NewLoop(props: {
  readonly factory: string;
  /** The page it is a place of. */
  readonly back: string;
}) {
  const { factory, back } = props;
  const { ask } = useServices();
  const { data, isError } = useQuery(loopFormQuery(ask, factory));
  return (
    <FormPage>
      <ThingHead
        back={{ text: back, to: placeOf(factory, "improvement") }}
        title="New self-improvement loop"
        about="Watches the factory for problems and starts a task that fixes one, or proposes a change."
      />
      {data !== undefined ? (
        <Form factory={factory} choices={data} />
      ) : isError ? (
        <Unavailable
          what="The server does not say what a loop of this factory can be."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
        />
      ) : (
        <Content state={{ kind: "loading", label: "Loading the form" }}>
          <Form
            factory={factory}
            choices={{
              now: "",
              zone: { name: "UTC", offsetMinutes: 0 },
              stages: [],
              scorers: [],
            }}
          />
        </Content>
      )}
    </FormPage>
  );
}
